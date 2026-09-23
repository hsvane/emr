/**
 * Translation jobs (spec §12.5, §12.6, §15.4).
 *
 * - `translation.translate` (queue `translation`): one field into one locale, enqueued by the
 *   eager write hook. Idempotent by `source_hash`: a retry after success finds the row and stops.
 *   The queue is fair per tenant (`FAIR_QUEUES`) and every provider call spends from the tenant's
 *   rate-limit window; a spent window or a provider failure throws so the queue retries later,
 *   and nothing partial is stored.
 * - `translation.backfill` (task): translates existing content in batches — the canonical example
 *   of a heavy task calling an external API.
 */
import { Type } from '@sinclair/typebox';

import { listTranslatableSources, translatableEntries, type TranslatableEntry } from '@mjolnir/db';

import { isEntityAllowed, readTranslationSettings, tenantTranslator } from './engine.js';
import { TRANSLATE_JOB } from './hooks.js';
import {
  targetLocaleOf,
  TranslationRateLimited,
  translateField,
  type TranslationDeps,
} from './service.js';
import type { RequestContext } from '../../lib/context.js';
import {
  defineJob,
  defineTask,
  type JobRunInfo,
  type TaskContext,
} from '../../lib/jobs-registry.js';
import { AppError } from '../../lib/problem.js';

export interface TranslateJobPayload extends Record<string, unknown> {
  tenantId: string;
  entityType: string;
  entityId: string;
  field: string;
  targetLocale: string;
}

const depsOf = (services: JobRunInfo['services'] | TaskContext['services']): TranslationDeps => ({
  config: services.config,
  rateLimit: services.stores.rateLimit,
});

export const translateJob = defineJob<TranslateJobPayload>({
  name: TRANSLATE_JOB,
  queue: 'translation',
  async handler(ctx, payload, job) {
    try {
      const outcome = await translateField(ctx, depsOf(job.services), {
        entityType: payload.entityType,
        entityId: payload.entityId,
        field: payload.field,
        targetLocale: payload.targetLocale,
        auditAction: 'translation.generated',
        signal: job.signal,
      });
      ctx.log.debug(
        {
          entityType: payload.entityType,
          field: payload.field,
          targetLocale: payload.targetLocale,
          outcome: outcome.kind,
        },
        'translation job done',
      );
    } catch (err) {
      // The tenant turned translation off or restricted the entity since the job was queued.
      if (
        err instanceof AppError &&
        (err.code === 'translation_disabled' || err.code === 'translation_entity_not_allowed')
      ) {
        ctx.log.info({ code: err.code, entityType: payload.entityType }, 'translation job skipped');
        return;
      }
      throw err;
    }
  },
});

export interface BackfillParams extends Record<string, unknown> {
  entityTypes?: string[];
  targetLocales?: string[];
  since?: string;
}

const BackfillParamsSchema = Type.Object({
  entityTypes: Type.Optional(
    Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 20 }),
  ),
  targetLocales: Type.Optional(
    Type.Array(Type.String({ minLength: 2, maxLength: 10 }), { maxItems: 20 }),
  ),
  since: Type.Optional(Type.String({ format: 'date-time' })),
});

const BATCH = 100;
/** Consecutive provider failures after which the backfill gives up instead of burning budget. */
const MAX_CONSECUTIVE_FAILURES = 10;

async function waitUntil(resetAt: Date, signal: AbortSignal): Promise<void> {
  while (!signal.aborted && Date.now() < resetAt.getTime()) {
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(1000, resetAt.getTime() - Date.now())),
    );
  }
}

async function backfill(ctx: RequestContext, params: BackfillParams, task: TaskContext) {
  const deps = depsOf(task.services);
  const settings = await readTranslationSettings(ctx);
  const { translator } = await tenantTranslator(ctx, deps.config, settings);
  if (settings.mode === 'off' || translator.provider.id === 'none') {
    throw new AppError({ status: 409, code: 'translation_disabled' });
  }
  const targets = [
    ...new Set(
      (params.targetLocales ?? settings.targetLocales).map((l) => targetLocaleOf(deps.config, l)),
    ),
  ];
  if (targets.length === 0) {
    throw new AppError({ status: 422, code: 'invalid_task_params', detail: 'no target locales' });
  }
  const since = params.since ? new Date(params.since) : undefined;
  const entries = translatableEntries().filter(
    (entry: TranslatableEntry) =>
      (!params.entityTypes || params.entityTypes.includes(entry.entityType)) &&
      isEntityAllowed(settings, entry.entityType),
  );
  const totals = { translated: 0, cached: 0, keptReviewed: 0, skipped: 0, failed: 0 };
  let consecutiveFailures = 0;
  for (const [index, entry] of entries.entries()) {
    let after: string | undefined;
    for (;;) {
      if (task.signal.aborted) return { ...totals, cancelled: true };
      const page = await listTranslatableSources(ctx.db.read, entry, {
        limit: BATCH,
        ...(after ? { after } : {}),
        ...(since ? { since } : {}),
      });
      for (const source of page) {
        for (const targetLocale of targets) {
          for (;;) {
            try {
              const outcome = await translateField(ctx, deps, {
                entityType: entry.entityType,
                entityId: source.id,
                field: entry.field,
                targetLocale,
                auditAction: 'translation.generated',
                settings,
                signal: task.signal,
              });
              if (outcome.kind === 'translated') totals.translated += 1;
              else if (outcome.kind === 'cached') totals.cached += 1;
              else if (outcome.kind === 'kept_reviewed') totals.keptReviewed += 1;
              else totals.skipped += 1;
              consecutiveFailures = 0;
              break;
            } catch (err) {
              if (err instanceof TranslationRateLimited) {
                // The provider budget of this tenant is spent for the window: wait, then retry.
                await task.progress(
                  Math.round((index / entries.length) * 100),
                  `rate limited until ${err.resetAt.toISOString()}`,
                );
                await waitUntil(err.resetAt, task.signal);
                if (task.signal.aborted) return { ...totals, cancelled: true };
                continue;
              }
              totals.failed += 1;
              consecutiveFailures += 1;
              task.log.warn(
                { err, entityType: entry.entityType, targetLocale },
                'backfill item failed',
              );
              if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) throw err;
              break;
            }
          }
        }
      }
      const last = page.at(-1);
      if (page.length < BATCH || !last) break;
      after = last.id;
      await task.progress(
        Math.round(((index + 0.5) / entries.length) * 100),
        `${entry.entityType}.${entry.field}: ${totals.translated} translated`,
      );
    }
    await task.progress(Math.round(((index + 1) / entries.length) * 100));
  }
  return totals;
}

export const translationBackfill = defineTask<BackfillParams>({
  key: 'translation.backfill',
  queue: 'tasks',
  paramsSchema: BackfillParamsSchema,
  permission: 'translations.review',
  schedulable: true,
  // Every provider call is billed; a failed run is not replayed automatically (§12.6).
  sideEffects: true,
  description:
    'Translates existing translatable content into the target locales in batches, within the tenant rate limit.',
  run: backfill,
});

export default { jobs: [translateJob], tasks: [translationBackfill] };
