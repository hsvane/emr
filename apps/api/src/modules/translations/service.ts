/**
 * Content translation (spec §15.4). The original text is never touched: translations are derived
 * rows in `content_translations`, keyed by entity, field and target locale and valid for the
 * `source_hash` they were made from.
 *
 * `translateField` is the single path to a provider — the job, the on-demand route and the
 * backfill task all go through it — so the checks (mode, allowed entities, cache by hash, reviewed
 * rows never overwritten, per-tenant rate limit, glossary) cannot be skipped by one caller.
 */
import type { MjolnirConfig } from '@mjolnir/config';
import {
  loadTranslatableSources,
  sourceHash,
  translatableEntry,
  translatableOrganizations,
  type TranslatableEntry,
  type TranslatableSource,
} from '@mjolnir/db';
import type {
  ReviewQueueItem,
  ReviewQueueQuery,
  TranslatableText,
  Translation,
  TranslationHealth,
  TranslationParams,
} from '@mjolnir/schemas';
import { normalizeLocale, TranslationError } from '@mjolnir/translation';

import {
  isEntityAllowed,
  readTranslationSettings,
  tenantTranslator,
  type TranslationSettings,
} from './engine.js';
import {
  findTranslation,
  findTranslationsFor,
  listTranslations,
  upsertTranslation,
  type TranslationRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import { cursorCodec, type CursorCodec, type CursorPayload } from '../../lib/cursor.js';
import { inScope, orgScope } from '../../lib/org-scope.js';
import { AppError } from '../../lib/problem.js';
import type { RateLimitStore } from '../../stores/rate-limit-store.js';

/** Provider calls per tenant per minute, across API and worker processes (spec §15.4). */
export const TRANSLATION_RATE_LIMIT = 120;
export const TRANSLATION_RATE_WINDOW_MS = 60_000;

export interface TranslationDeps {
  config: MjolnirConfig;
  rateLimit: RateLimitStore;
}

export type TranslateOutcome =
  /** A provider call produced a new machine row. */
  | { kind: 'translated'; row: TranslationRow }
  /** A row for the current source already existed; no provider call. */
  | { kind: 'cached'; row: TranslationRow }
  /** A reviewed row exists for an older source; it is kept and shown as stale. */
  | { kind: 'kept_reviewed'; row: TranslationRow }
  /** Nothing to translate: empty source, or it is already in the target locale. */
  | { kind: 'skipped'; reason: 'empty' | 'same_locale' | 'missing' };

/** Raised when the tenant's provider budget for the current window is spent; the job retries. */
export class TranslationRateLimited extends Error {
  override readonly name = 'TranslationRateLimited';

  constructor(readonly resetAt: Date) {
    super('translation rate limit reached for this tenant');
  }
}

export function supportedLocales(config: MjolnirConfig): string[] {
  return config.APP_SUPPORTED_LOCALES.split(',')
    .map((locale) => locale.trim())
    .filter(Boolean);
}

export function entryOr404(entityType: string, field: string): TranslatableEntry {
  const entry = translatableEntry(entityType, field);
  if (!entry)
    throw new AppError({ status: 404, code: 'not_found', detail: `${entityType}.${field}` });
  return entry;
}

/**
 * Translations reveal the entity's text, so they need the permission that reads the entity and,
 * for organization-scoped entities (EMR, plan/14), the row's organization in the caller's scope
 * (404 otherwise, like the entity's own routes).
 */
export async function requireEntityRead(
  ctx: RequestContext,
  entry: TranslatableEntry,
  entityId: string,
): Promise<void> {
  ctx.require(entry.readPermission);
  if (!entry.organization) return;
  const orgs = await translatableOrganizations(ctx.db.read, entry, [entityId]);
  const organizationId = orgs.get(entityId);
  if (!organizationId || !inScope(await orgScope(ctx), organizationId)) {
    throw new AppError({ status: 404, code: 'not_found' });
  }
}

const sameLanguage = (a: string, b: string) =>
  a.toLowerCase().split('-')[0] === b.toLowerCase().split('-')[0];

/** The locale a translation into `requested` is stored under (`es-MX` → `es` when only `es` exists). */
export function targetLocaleOf(config: MjolnirConfig, requested: string): string {
  return normalizeLocale(requested, supportedLocales(config)) ?? requested;
}

export async function translateField(
  ctx: RequestContext,
  deps: TranslationDeps,
  input: {
    entityType: string;
    entityId: string;
    field: string;
    targetLocale: string;
    /** `translation.requested` from the on-demand route, `translation.generated` otherwise. */
    auditAction: 'translation.requested' | 'translation.generated';
    settings?: TranslationSettings;
    signal?: AbortSignal;
  },
): Promise<TranslateOutcome> {
  const entry = entryOr404(input.entityType, input.field);
  // Read-after-write: a job may run right after the commit that wrote the source (§7.3). Looked
  // up first so an entity that does not exist here is a 404 whatever the tenant's settings.
  const [source] = await loadTranslatableSources(ctx.db.write, entry, [input.entityId]);
  if (!source) return { kind: 'skipped', reason: 'missing' };
  const { settings, resolved, translator } = await tenantTranslator(
    ctx,
    deps.config,
    input.settings,
  );
  if (settings.mode === 'off' || translator.provider.id === 'none') {
    throw new AppError({ status: 409, code: 'translation_disabled' });
  }
  if (!isEntityAllowed(settings, entry.entityType)) {
    throw new AppError({
      status: 403,
      code: 'translation_entity_not_allowed',
      detail: entry.entityType,
    });
  }
  const text = source.text ?? '';
  if (text.trim().length === 0) return { kind: 'skipped', reason: 'empty' };
  const sourceLocale = source.locale ?? ctx.locale;
  const targetLocale = input.targetLocale;
  if (sameLanguage(sourceLocale, targetLocale)) return { kind: 'skipped', reason: 'same_locale' };

  const hash = sourceHash(text);
  const key = {
    entityType: entry.entityType,
    entityId: input.entityId,
    field: entry.field,
    targetLocale,
  };
  const existing = await findTranslation(ctx.db.write, key);
  const audit = () =>
    ctx.audit({
      action: input.auditAction,
      entityType: entry.entityType,
      entityId: input.entityId,
      // Never the text (spec §15.4 privacy): which field, which locales, which provider.
      after: { field: entry.field, sourceLocale, targetLocale, provider: translator.provider.id },
    });
  if (existing && existing.sourceHash === hash) {
    if (input.auditAction === 'translation.requested') await ctx.db.transaction(audit);
    return { kind: 'cached', row: existing };
  }
  if (existing && existing.status === 'reviewed') {
    // A human's text is not overwritten because the source moved; it shows as stale (§15.4).
    return { kind: 'kept_reviewed', row: existing };
  }

  const limit = await deps.rateLimit.hit(
    `translation:${ctx.tenant.id}`,
    TRANSLATION_RATE_WINDOW_MS,
    TRANSLATION_RATE_LIMIT,
  );
  if (!limit.allowed) throw new TranslationRateLimited(new Date(limit.resetAt));

  // Only the text and the locales leave the process; the glossary is the tenant's own terms.
  const result = await translator.translate({
    text,
    sourceLocale,
    targetLocale,
    glossary: settings.glossary,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const at = new Date();
  await ctx.db.transaction(async (tx) => {
    await upsertTranslation(
      tx,
      {
        ...key,
        sourceLocale,
        sourceHash: hash,
        text: result.text,
        provider: resolved.provider,
        status: 'machine',
        reviewedBy: null,
        reviewedAt: null,
      },
      at,
    );
    await audit();
  });
  const row = await findTranslation(ctx.db.write, key);
  if (!row) throw new Error('translation row vanished after upsert');
  return { kind: 'translated', row };
}

export function toTranslation(row: TranslationRow, currentHash: string | null): Translation {
  return {
    entityType: row.entityType,
    entityId: row.entityId,
    field: row.field,
    sourceLocale: row.sourceLocale,
    targetLocale: row.targetLocale,
    text: row.text,
    status: row.status,
    stale: currentHash !== null && row.sourceHash !== currentHash,
    provider: row.provider,
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Maps what a provider call can throw onto Problem Details for the on-demand route. */
function problemFor(err: unknown): never {
  if (err instanceof TranslationRateLimited) {
    const seconds = Math.max(1, Math.ceil((err.resetAt.getTime() - Date.now()) / 1000));
    throw new AppError({
      status: 429,
      code: 'rate_limited',
      headers: { 'retry-after': String(seconds) },
    });
  }
  if (err instanceof TranslationError) {
    throw new AppError({ status: 502, code: 'translation_failed', detail: err.code, cause: err });
  }
  throw err;
}

/** `POST /v1/translations/:entityType/:entityId/:field` (on demand, cached for every viewer). */
export async function requestTranslation(
  ctx: RequestContext,
  deps: TranslationDeps,
  params: TranslationParams,
  requestedLocale: string,
): Promise<Translation> {
  const entry = entryOr404(params.entityType, params.field);
  await requireEntityRead(ctx, entry, params.entityId);
  const targetLocale = targetLocaleOf(deps.config, requestedLocale);
  let outcome: TranslateOutcome;
  try {
    outcome = await translateField(ctx, deps, {
      entityType: entry.entityType,
      entityId: params.entityId,
      field: entry.field,
      targetLocale,
      auditAction: 'translation.requested',
    });
  } catch (err) {
    problemFor(err);
  }
  if (outcome.kind === 'skipped') {
    if (outcome.reason === 'missing') throw new AppError({ status: 404, code: 'not_found' });
    throw new AppError({ status: 422, code: 'translation_not_needed', detail: outcome.reason });
  }
  const [source] = await loadTranslatableSources(ctx.db.read, entry, [params.entityId]);
  return toTranslation(outcome.row, source?.text ? sourceHash(source.text) : null);
}

/** `PUT …`: a reviewer's text replaces the machine one and is never overwritten automatically. */
export async function reviewTranslation(
  ctx: RequestContext,
  deps: TranslationDeps,
  params: TranslationParams,
  body: { targetLocale: string; text: string },
): Promise<Translation> {
  const entry = entryOr404(params.entityType, params.field);
  await requireEntityRead(ctx, entry, params.entityId);
  const [source] = await loadTranslatableSources(ctx.db.write, entry, [params.entityId]);
  if (!source || !source.text) throw new AppError({ status: 404, code: 'not_found' });
  const targetLocale = targetLocaleOf(deps.config, body.targetLocale);
  const key = {
    entityType: entry.entityType,
    entityId: params.entityId,
    field: entry.field,
    targetLocale,
  };
  const reviewer = ctx.principal.kind === 'user' ? ctx.principal.id : null;
  const hash = sourceHash(source.text);
  const at = new Date();
  await ctx.db.transaction(async (tx) => {
    const before = await findTranslation(tx, key);
    await upsertTranslation(
      tx,
      {
        ...key,
        sourceLocale: source.locale ?? ctx.locale,
        sourceHash: hash,
        text: body.text,
        provider: before?.provider ?? 'human',
        status: 'reviewed',
        reviewedBy: reviewer,
        reviewedAt: at,
      },
      at,
    );
    await ctx.audit({
      action: 'translation.reviewed',
      entityType: entry.entityType,
      entityId: params.entityId,
      before: before ? { status: before.status, stale: before.sourceHash !== hash } : null,
      after: { field: entry.field, targetLocale, status: 'reviewed' },
    });
  });
  const row = await findTranslation(ctx.db.write, key);
  if (!row) throw new Error('translation row vanished after review');
  return toTranslation(row, hash);
}

/**
 * Attaches the stored translations into `requested` to a list of rows of one translatable field:
 * the `{ text, locale, translations }` shape of `?translate=<locale>` (spec §15.4). Rows without
 * text are left out of the map. Returns nothing when translation is off for the tenant.
 */
export async function translatableTexts(
  ctx: RequestContext,
  config: MjolnirConfig,
  entityType: string,
  field: string,
  items: readonly { id: string; text: string | null; locale: string | null }[],
  requested: string,
): Promise<Map<string, TranslatableText>> {
  const out = new Map<string, TranslatableText>();
  const withText = items.filter((item) => item.text);
  for (const item of withText) {
    out.set(item.id, { text: item.text as string, locale: item.locale, translations: {} });
  }
  if (withText.length === 0) return out;
  const settings = await readTranslationSettings(ctx);
  if (settings.mode === 'off') return out;
  const targetLocale = targetLocaleOf(config, requested);
  const rows = await findTranslationsFor(
    ctx.db.read,
    entityType,
    field,
    withText.map((item) => item.id),
    targetLocale,
  );
  for (const row of rows) {
    const value = out.get(row.entityId);
    if (!value) continue;
    value.translations[row.targetLocale] = {
      text: row.text,
      status: row.status,
      stale: row.sourceHash !== sourceHash(value.text),
      provider: row.provider,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  return out;
}

interface QueueCursor extends CursorPayload {
  updatedAt: string;
  id: string;
}

const isQueueCursor = (value: unknown): value is QueueCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as QueueCursor).updatedAt === 'string' &&
  typeof (value as QueueCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as QueueCursor).updatedAt));

export function reviewQueueCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'translations');
}

/** Ids of translation rows whose organization-scoped entity lies outside the caller's scope. */
async function outOfScopeRows(
  ctx: RequestContext,
  rows: readonly TranslationRow[],
): Promise<Set<string>> {
  const out = new Set<string>();
  const scoped = rows.filter((row) => translatableEntry(row.entityType, row.field)?.organization);
  if (scoped.length === 0) return out;
  const scope = await orgScope(ctx);
  for (const row of scoped) {
    const entry = translatableEntry(row.entityType, row.field) as TranslatableEntry;
    const orgs = await translatableOrganizations(ctx.db.read, entry, [row.entityId]);
    const organizationId = orgs.get(row.entityId);
    if (!organizationId || !inScope(scope, organizationId)) out.add(row.id);
  }
  return out;
}

/** Pages scanned for `status = stale`, which is computed from the current sources (§15.4). */
const STALE_SCAN_PAGES = 10;

async function currentSources(
  ctx: RequestContext,
  rows: readonly TranslationRow[],
): Promise<Map<string, TranslatableSource>> {
  const byEntry = new Map<string, { entry: TranslatableEntry; ids: Set<string> }>();
  for (const row of rows) {
    const entry = translatableEntry(row.entityType, row.field);
    if (!entry) continue;
    const key = `${row.entityType}.${row.field}`;
    const group = byEntry.get(key) ?? { entry, ids: new Set<string>() };
    group.ids.add(row.entityId);
    byEntry.set(key, group);
  }
  const out = new Map<string, TranslatableSource>();
  for (const [key, group] of byEntry) {
    for (const source of await loadTranslatableSources(ctx.db.read, group.entry, [...group.ids])) {
      out.set(`${key}:${source.id}`, source);
    }
  }
  return out;
}

/**
 * `GET /v1/translations/review-queue`: translations with the current original next to them, for
 * the side-by-side review page. Only fields the reviewer may read are included.
 */
export async function reviewQueue(
  ctx: RequestContext,
  codec: CursorCodec,
  query: ReviewQueueQuery,
): Promise<{ items: ReviewQueueItem[]; nextCursor: string | null }> {
  const limit = query.limit ?? 25;
  const cursor = query.cursor ? codec.decode(query.cursor, isQueueCursor) : undefined;
  let after = cursor ? { updatedAt: new Date(cursor.updatedAt), id: cursor.id } : undefined;
  const items: ReviewQueueItem[] = [];
  let last: TranslationRow | undefined;
  let more = false;
  const scanPages = query.status === 'stale' ? STALE_SCAN_PAGES : 1;
  for (let page = 0; page < scanPages && items.length < limit; page += 1) {
    const rows = await listTranslations(ctx.db.read, {
      limit,
      ...(query.status === 'machine' || query.status === 'reviewed'
        ? { status: query.status }
        : {}),
      ...(query.targetLocale ? { targetLocale: query.targetLocale } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(after ? { after } : {}),
    });
    const pageRows = rows.slice(0, limit);
    more = rows.length > limit;
    const sources = await currentSources(ctx, pageRows);
    const outOfScope = await outOfScopeRows(ctx, pageRows);
    for (const row of pageRows) {
      last = row;
      const entry = translatableEntry(row.entityType, row.field);
      if (!entry || !ctx.can(entry.readPermission) || outOfScope.has(row.id)) continue;
      const source = sources.get(`${row.entityType}.${row.field}:${row.entityId}`);
      const currentHash = source?.text ? sourceHash(source.text) : null;
      const translation = toTranslation(row, currentHash);
      if (query.status === 'stale' && !translation.stale) continue;
      items.push({
        translation,
        original: source?.text ? { text: source.text, locale: source.locale } : null,
      });
      if (items.length >= limit) {
        more = more || pageRows.indexOf(row) < pageRows.length - 1;
        break;
      }
    }
    if (!more || !last) break;
    after = { updatedAt: last.updatedAt, id: last.id };
  }
  const nextCursor =
    more && last ? codec.encode({ updatedAt: last.updatedAt.toISOString(), id: last.id }) : null;
  return { items, nextCursor };
}

/**
 * Translates a text that is not stored yet — the inbox composer's "translate my reply to the
 * contact's locale" preview (spec §15.4). Same gates as `translateField` (mode, provider, allowed
 * entity type, tenant rate limit, glossary); the audit entry names the conversation, never the text.
 */
export async function previewTranslation(
  ctx: RequestContext,
  deps: TranslationDeps,
  input: {
    text: string;
    sourceLocale: string;
    targetLocale: string;
    entityType: string;
    audit: { entityType: string; entityId: string };
  },
): Promise<{ text: string; sourceLocale: string; targetLocale: string }> {
  const { settings, resolved, translator } = await tenantTranslator(ctx, deps.config);
  if (settings.mode === 'off' || translator.provider.id === 'none') {
    throw new AppError({ status: 409, code: 'translation_disabled' });
  }
  if (!isEntityAllowed(settings, input.entityType)) {
    throw new AppError({
      status: 403,
      code: 'translation_entity_not_allowed',
      detail: input.entityType,
    });
  }
  const targetLocale = targetLocaleOf(deps.config, input.targetLocale);
  if (sameLanguage(input.sourceLocale, targetLocale)) {
    throw new AppError({ status: 422, code: 'translation_not_needed', detail: 'same_locale' });
  }
  let text: string;
  try {
    const limit = await deps.rateLimit.hit(
      `translation:${ctx.tenant.id}`,
      TRANSLATION_RATE_WINDOW_MS,
      TRANSLATION_RATE_LIMIT,
    );
    if (!limit.allowed) throw new TranslationRateLimited(new Date(limit.resetAt));
    ({ text } = await translator.translate({
      text: input.text,
      sourceLocale: input.sourceLocale,
      targetLocale,
      glossary: settings.glossary,
    }));
  } catch (err) {
    problemFor(err);
  }
  await ctx.db.transaction(() =>
    ctx.audit({
      action: 'translation.requested',
      entityType: input.audit.entityType,
      entityId: input.audit.entityId,
      after: {
        preview: true,
        sourceLocale: input.sourceLocale,
        targetLocale,
        provider: resolved.provider,
      },
    }),
  );
  return { text, sourceLocale: input.sourceLocale, targetLocale };
}

/** "Test connection" of the settings page: is the effective provider reachable? */
export async function providerHealth(
  ctx: RequestContext,
  config: MjolnirConfig,
): Promise<TranslationHealth> {
  const { translator } = await tenantTranslator(ctx, config);
  const provider = translator.provider;
  const ok = provider.id !== 'none' && (await provider.healthcheck());
  let locales: string[] = [];
  if (ok) {
    try {
      locales = await provider.supportedLocales();
    } catch (err) {
      ctx.log.warn({ err, provider: provider.id }, 'translation provider did not list its locales');
    }
  }
  return { provider: provider.id, ok, supportedLocales: locales };
}
