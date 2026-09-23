/**
 * The write side of `translatable()` (spec §15.4) that needs `ctx`: a module that writes a
 * translatable field
 *
 * 1. stores the source locale from `detectSourceLocale()` in `<field>_locale`, and
 * 2. calls `afterTranslatableWrite()` once its transaction has committed, which enqueues
 *    `translation.translate` per target locale when the tenant runs `eager` mode.
 *
 * Enqueuing after the commit matters: a worker (or the inline test queue) must find the row.
 */
import type { MjolnirConfig } from '@mjolnir/config';
import { resolveSourceLocale, type SourceLocale } from '@mjolnir/translation';

import { isEntityAllowed, readTranslationSettings, tenantTranslator } from './engine.js';
import { supportedLocales, targetLocaleOf } from './service.js';
import type { RequestContext } from '../../lib/context.js';

export const TRANSLATE_JOB = 'translation.translate';

/** Provider locale lists change rarely; one lookup per tenant per hour is plenty. */
const PROVIDER_LOCALES_TTL_SECONDS = 60 * 60;
const PROVIDER_LOCALES_KEY = 'translation:provider-locales';

/**
 * Locales detection may settle on: the deployment's plus the ones the tenant's provider
 * translates from, so an inbound message in Portuguese is recognised even when the panel only
 * speaks English and Spanish.
 */
async function knownLocales(ctx: RequestContext, config: MjolnirConfig): Promise<string[]> {
  const base = supportedLocales(config);
  const cached = await ctx.cache.get<string[]>(PROVIDER_LOCALES_KEY);
  if (cached) return [...new Set([...base, ...cached])];
  const { settings, translator } = await tenantTranslator(ctx, config);
  let extra: string[] = [];
  if (settings.mode !== 'off' && translator.provider.id !== 'none') {
    try {
      extra = await translator.provider.supportedLocales();
    } catch (err) {
      ctx.log.warn(
        { err, provider: translator.provider.id },
        'translation provider locales unavailable',
      );
    }
  }
  await ctx.cache.set(PROVIDER_LOCALES_KEY, extra, PROVIDER_LOCALES_TTL_SECONDS);
  return [...new Set([...base, ...extra])];
}

/**
 * The source locale of a text written by someone whose locale is `authorLocale` (the request's
 * `ctx.locale` by default): the author's, unless `tinyld` confidently detects another language.
 */
export async function detectSourceLocale(
  ctx: RequestContext,
  config: MjolnirConfig,
  text: string | null | undefined,
  authorLocale: string = ctx.locale,
): Promise<SourceLocale> {
  if (!text) return { locale: authorLocale, detected: false };
  return resolveSourceLocale({ text, authorLocale, supported: await knownLocales(ctx, config) });
}

/**
 * Enqueues the eager translations of one field after its write committed. Does nothing unless the
 * tenant runs `eager` with a configured provider and allows the entity type (acceptance: `off`,
 * or `none` without a tenant override, enqueues nothing).
 */
export async function afterTranslatableWrite(
  ctx: RequestContext,
  config: MjolnirConfig,
  input: { entityType: string; entityId: string; field: string; sourceLocale: string | null },
): Promise<number> {
  const settings = await readTranslationSettings(ctx);
  if (settings.mode !== 'eager' || settings.targetLocales.length === 0) return 0;
  if (!isEntityAllowed(settings, input.entityType)) return 0;
  const { translator } = await tenantTranslator(ctx, config, settings);
  if (translator.provider.id === 'none') return 0;
  const source = input.sourceLocale?.toLowerCase().split('-')[0];
  const targets = [
    ...new Set(settings.targetLocales.map((locale) => targetLocaleOf(config, locale))),
  ].filter((locale) => locale.toLowerCase().split('-')[0] !== source);
  for (const targetLocale of targets) {
    await ctx.jobs.enqueue(
      TRANSLATE_JOB,
      {
        tenantId: ctx.tenant.id,
        entityType: input.entityType,
        entityId: input.entityId,
        field: input.field,
        targetLocale,
      },
      {
        singletonKey: `translate:${ctx.tenant.id}:${input.entityType}:${input.entityId}:${input.field}:${targetLocale}`,
      },
    );
  }
  return targets.length;
}
