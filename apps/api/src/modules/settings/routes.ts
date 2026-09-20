/** Settings routes (spec §11.4). */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { SettingKeyParams, SettingView, UpdateSettingBody } from './schemas.js';
import { list, update } from './service.js';
import { errorResponses, ref } from '../../lib/schemas.js';

const settingsModule: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(SettingView);

  app.get(
    '/v1/settings',
    {
      config: { permission: 'settings.read' },
      schema: {
        tags: ['settings'],
        summary: 'List settings',
        description:
          'Tenant settings, plus the platform scope when the session belongs to the system tenant. Secrets are masked.',
        response: { 200: Type.Array(ref(SettingView)), ...errorResponses },
      },
    },
    (request) => list(request),
  );

  app.put(
    '/v1/settings/:key',
    {
      config: { permission: 'settings.read' },
      schema: {
        tags: ['settings'],
        summary: 'Update a setting',
        description:
          'The permission declared by the setting (`settings.write` for most tenant keys, `platform.settings.write` for platform keys) is enforced per key; SMTP and storage keys need step-up.',
        params: SettingKeyParams,
        body: UpdateSettingBody,
        response: { 200: ref(SettingView), ...errorResponses },
      },
    },
    (request) => update(request, request.params.key, request.body),
  );
};

export default settingsModule;
