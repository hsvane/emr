/**
 * Development-only routes used to exercise the error and performance streams (plan Stage 1,
 * acceptance criterion 5). Registered only when `APP_ENV=development`.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { errorResponses } from '../../lib/schemas.js';

const SLOW_MS = 3000;

const devRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/dev/error',
    {
      config: { public: true },
      schema: {
        tags: ['dev'],
        summary: 'Throws an unexpected error (development only)',
        response: { 200: Type.Object({ ok: Type.Boolean() }), ...errorResponses },
      },
    },
    async () => {
      throw new Error('induced error');
    },
  );

  app.get(
    '/dev/slow',
    {
      config: { public: true },
      schema: {
        tags: ['dev'],
        summary: `Answers after ${SLOW_MS} ms (development only)`,
        response: {
          200: Type.Object({ ok: Type.Boolean(), waitedMs: Type.Integer() }),
          ...errorResponses,
        },
      },
    },
    async () => {
      await new Promise((resolveWait) => setTimeout(resolveWait, SLOW_MS));
      return { ok: true, waitedMs: SLOW_MS };
    },
  );
};

export default devRoutes;
