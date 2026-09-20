/**
 * OpenAPI document generation (spec §10.6) and the interactive UI at `/docs`. The same document
 * is written to `packages/api-client/openapi.json` by `pnpm openapi:emit`.
 */
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

import { RELEASE } from '../release.js';

const swaggerPlugin: FastifyPluginAsync = async (app) => {
  const { config } = app.apiConfig;

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: `${config.APP_NAME} API`,
        version: RELEASE,
      },
      servers: [{ url: config.APP_API_URL }],
      tags: [
        { name: 'health', description: 'Liveness and readiness probes' },
        { name: 'public', description: 'Unauthenticated configuration for the panel' },
        { name: 'client-reports', description: 'Client error and performance reports' },
      ],
    },
    refResolver: {
      // Named schemas ($id) become components instead of inline copies.
      buildLocalReference: (json, _baseUri, _fragment, i) =>
        typeof json.$id === 'string' ? json.$id : `def-${i}`,
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    staticCSP: true,
    uiConfig: { docExpansion: 'list', deepLinking: true },
  });
};

export default fp(swaggerPlugin, { name: 'swagger' });
