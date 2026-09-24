/**
 * `GET /public/config` (spec §16.1): the unauthenticated bootstrap the panel loads before
 * rendering anything. Nothing here is secret and nothing here is tenant data. Values that are
 * platform settings (name, feature switches, upload ceiling) are read live on every call.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { splitList } from '@mjolnir/config';

import { perf } from '../../lib/perf.js';
import { errorResponses, ref } from '../../lib/schemas.js';
import { availableMfaMethods } from '../auth/service.js';

export const PublicConfig = Type.Object(
  {
    appName: Type.String(),
    locales: Type.Object({
      default: Type.String(),
      supported: Type.Array(Type.String()),
    }),
    mfaMethods: Type.Array(Type.String(), {
      description: 'MFA methods available to users (populated from Stage 3 on)',
    }),
    meta: Type.Object({ enabled: Type.Boolean() }),
    translation: Type.Object({ enabled: Type.Boolean() }),
    ai: Type.Object({ enabled: Type.Boolean() }),
    perf: Type.Object({
      slowPageMs: Type.Integer({
        description: 'Threshold for panel.slow_page reports; 0 disables client reporting',
      }),
    }),
    clientErrors: Type.Object({ enabled: Type.Boolean() }),
    files: Type.Object({
      maxUploadMb: Type.Integer({ description: 'Platform upload ceiling in megabytes' }),
    }),
    tenant: Type.Object({
      name: Type.String({
        description: 'Display name of the resolved tenant (the app name until Stage 2)',
      }),
    }),
    tenancy: Type.Object({
      mode: Type.Union([Type.Literal('single'), Type.Literal('multi')]),
      resolution: Type.Union([
        Type.Literal('subdomain'),
        Type.Literal('path'),
        Type.Literal('both'),
      ]),
      pathPrefix: Type.String(),
    }),
  },
  { $id: 'PublicConfig' },
);

const publicRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config } = app.apiConfig;
  app.addSchema(PublicConfig);

  app.get(
    '/public/config',
    {
      config: { public: true },
      schema: {
        tags: ['public'],
        summary: 'Panel bootstrap configuration',
        response: { 200: ref(PublicConfig), ...errorResponses },
      },
    },
    async () => ({
      appName: config.APP_NAME,
      locales: {
        default: config.APP_DEFAULT_LOCALE,
        supported: splitList(config.APP_SUPPORTED_LOCALES),
      },
      mfaMethods: availableMfaMethods(app),
      meta: { enabled: config.META_ENABLED },
      translation: { enabled: config.TRANSLATION_DEFAULT_PROVIDER !== 'none' },
      ai: { enabled: config.AI_ENABLED },
      perf: { slowPageMs: config.LOG_PERF_ENABLED ? perf.thresholds().slow_page_ms : 0 },
      clientErrors: { enabled: config.LOG_CLIENT_ERRORS_ENABLED },
      files: { maxUploadMb: config.STORAGE_MAX_UPLOAD_MB },
      tenant: { name: config.APP_NAME },
      tenancy: {
        mode: config.TENANCY_MODE,
        resolution: config.TENANCY_RESOLUTION,
        pathPrefix: config.TENANCY_PATH_PREFIX,
      },
    }),
  );
};

export default publicRoutes;
