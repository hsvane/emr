/**
 * Integrations routes (spec §13.2, §13.3)
 *
 * - GET /v1/integrations/meta/authorize - OAuth start
 * - GET /v1/integrations/meta/callback - OAuth callback
 * - POST /v1/integrations/meta/assets/select - Create channels from selected assets
 * - GET /v1/channels - List channels
 * - GET /v1/channels/:id - Get channel details
 * - PATCH /v1/channels/:id - Update channel (mfa_sender flag, etc.)
 * - DELETE /v1/channels/:id - Disconnect channel
 * - GET /v1/channels/:id/templates/sync - Sync WhatsApp templates
 * - GET /webhooks/meta - Webhook subscription challenge
 * - POST /webhooks/meta - Webhook events
 * - GET /webhooks/meta/deauthorize - Deauth challenge
 * - POST /webhooks/meta/deauthorize - Deauth request
 * - GET /webhooks/meta/data-deletion - Data deletion challenge
 * - POST /webhooks/meta/data-deletion - Data deletion request
 */

import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import secureJsonParse from 'secure-json-parse';

import { newId } from '@mjolnir/db';
import { Id } from '@mjolnir/schemas';

import {
  getChannelRouteByExternalId,
  webhookEventExists,
  insertWebhookEvent,
  updateChannelMfaSender,
  updateChannelName,
  type ChannelRow,
} from './repository.js';
import {
  AuthorizeQuery,
  CallbackQuery,
  Channel,
  SelectAssetsBody,
  UpdateChannelBody,
  WATemplate,
} from './schemas.js';
import {
  generateAuthorizeUrl,
  validateOAuthState,
  exchangeCodeForAssets,
  selectAssets,
  verifyWebhookSignature,
  deriveWebhookEventId,
  generateDataDeletionConfirmationCode,
  disconnectChannel,
  listChannels,
  getChannel,
} from './service.js';
import { AppError } from '../../lib/problem.js';
import { safeFetch } from '../../lib/safe-fetch.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import {
  getWATemplateByName,
  getWATemplates,
  insertWATemplate,
  updateWATemplate,
} from '../inbox/repository.js';

const IdParams = Type.Object({ id: Id });

/** Shapes a `ChannelRow` into the `Channel` response schema (picture is optional, never `null`). */
function serializeChannel(ch: ChannelRow) {
  return {
    id: ch.id,
    type: ch.type,
    name: ch.name,
    status: ch.status,
    mfaSender: ch.mfaSender,
    externalId: ch.externalId,
    createdAt: ch.createdAt.toISOString(),
    updatedAt: ch.updatedAt.toISOString(),
    ...(ch.picture ? { picture: ch.picture } : {}),
  };
}

// Register channel management routes (always available, independent of Meta configuration)
function registerChannelRoutes(app: Parameters<FastifyPluginAsyncTypebox>[0]) {
  app.get(
    '/v1/channels',
    {
      config: { permission: 'channels.manage' },
      schema: {
        tags: ['integrations'],
        summary: 'List channels',
        response: { 200: Type.Array(ref(Channel)), ...errorResponses },
      },
    },
    async (request) => {
      const channels = await listChannels(request.ctx);
      return channels.map(serializeChannel);
    },
  );

  app.get(
    '/v1/channels/:id',
    {
      config: { permission: 'channels.manage' },
      schema: {
        tags: ['integrations'],
        summary: 'Get channel details',
        params: IdParams,
        response: { 200: ref(Channel), ...errorResponses },
      },
    },
    async (request) => {
      const channel = await getChannel(request.ctx, request.params.id);
      return serializeChannel(channel);
    },
  );

  app.patch(
    '/v1/channels/:id',
    {
      config: { permission: 'channels.manage' },
      schema: {
        tags: ['integrations'],
        summary: 'Update channel (mfa_sender, etc.)',
        params: IdParams,
        body: UpdateChannelBody,
        response: { 200: ref(Channel), ...errorResponses },
      },
    },
    async (request) => {
      const channel = await getChannel(request.ctx, request.params.id);

      if (request.body.mfaSender !== undefined) {
        await updateChannelMfaSender(request.ctx.db.write, channel.id, request.body.mfaSender);
      }
      if (request.body.name !== undefined) {
        await updateChannelName(request.ctx.db.write, channel.id, request.body.name);
      }

      const updated = await getChannel(request.ctx, request.params.id);
      await request.ctx.audit({
        action: 'channel.update',
        entityType: 'channel',
        entityId: channel.id,
        before: { mfaSender: channel.mfaSender, name: channel.name },
        after: { mfaSender: updated.mfaSender, name: updated.name },
      });

      return serializeChannel(updated);
    },
  );

  app.delete(
    '/v1/channels/:id',
    {
      config: { permission: 'channels.manage' },
      schema: {
        tags: ['integrations'],
        summary: 'Disconnect a channel',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      if (!app.data) {
        throw new AppError({ status: 503, code: 'service_unavailable' });
      }
      await disconnectChannel(request.ctx, request.params.id, app.data.system);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/channels/:id/templates',
    {
      config: { permission: 'channels.manage' },
      schema: {
        tags: ['integrations'],
        summary: 'List synced WhatsApp message templates for a channel',
        params: IdParams,
        response: { 200: Type.Array(ref(WATemplate)), ...errorResponses },
      },
    },
    async (request) => {
      const channel = await getChannel(request.ctx, request.params.id);
      const templates = await getWATemplates(request.ctx.db.read, channel.id);
      return templates.map((tpl) => ({
        id: tpl.id,
        name: tpl.name,
        languageCode: tpl.languageCode,
        status: tpl.status,
        parameterCount: tpl.parameterCount ?? 0,
        ...(tpl.category ? { category: tpl.category } : {}),
      }));
    },
  );

  app.get(
    '/v1/channels/:id/templates/sync',
    {
      config: { permission: 'channels.manage' },
      schema: {
        tags: ['integrations'],
        summary: 'Sync WhatsApp message templates',
        params: IdParams,
        response: { 200: Type.Object({ synced: Type.Number() }), ...errorResponses },
      },
    },
    async (request) => {
      const channel = await getChannel(request.ctx, request.params.id);

      if (channel.type !== 'whatsapp') {
        throw new AppError({
          status: 400,
          code: 'invalid_channel_type',
          detail: 'Templates only available for WhatsApp channels',
        });
      }

      const config = app.apiConfig.config;
      if (!config.META_ENABLED || !config.META_APP_ID || !config.META_APP_SECRET) {
        throw new AppError({
          status: 503,
          code: 'service_unavailable',
          detail: 'Meta integration not configured',
        });
      }
      if (!app.data) {
        throw new AppError({ status: 503, code: 'service_unavailable' });
      }

      // registerChannelRoutes runs before the outer `integrationsRoutes` closure builds its
      // shared graphClient/connectors, so this handler builds its own on demand.
      const { MetaGraphClient, WhatsAppMessagingConnector } = await import('@mjolnir/integrations');
      const graphClient = new MetaGraphClient({
        appId: config.META_APP_ID,
        appSecret: config.META_APP_SECRET,
        version: config.META_GRAPH_VERSION || 'v23.0',
        logger: app.loggers.logger,
        fetch: (url, init) => safeFetch(url, init),
      });
      const connector = new WhatsAppMessagingConnector({ graphClient, keys: app.data.keys });

      const templates = await connector.listTemplates(channel);

      let synced = 0;
      for (const tpl of templates) {
        const existing = await getWATemplateByName(
          request.ctx.db.read,
          channel.id,
          tpl.name,
          tpl.languageCode,
        );
        if (existing) {
          await updateWATemplate(request.ctx.db.write, existing.id, {
            status: tpl.status,
            category: tpl.category ?? null,
            parameterCount: tpl.parameterCount ?? 0,
            externalId: existing.externalId,
          });
        } else {
          await insertWATemplate(request.ctx.db.write, {
            id: newId(),
            channelId: channel.id,
            name: tpl.name,
            languageCode: tpl.languageCode,
            status: tpl.status,
            category: tpl.category ?? null,
            parameterCount: tpl.parameterCount ?? 0,
            externalId: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }
        synced++;
      }

      await request.ctx.audit({
        action: 'channel.templates_sync',
        entityType: 'channel',
        entityId: channel.id,
        after: { synced },
      });

      return { synced };
    },
  );
}

const integrationsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(Channel);
  app.addSchema(WATemplate);

  const config = app.apiConfig.config;

  // Always register channel management routes (independent of Meta configuration)
  registerChannelRoutes(app);

  // Meta routes are always mounted: `platform.meta.*` are live platform settings (spec §5.3), so
  // they answer 404 while Meta is off or its app is not configured, and start working as soon as
  // an operator completes the settings — no restart. Every connector reads the app credentials
  // through getters, at the time of use.
  await app.register(async (app) => {
    app.addHook('onRequest', async () => {
      if (!config.META_ENABLED || !config.META_APP_ID || !config.META_APP_SECRET) {
        throw new AppError({ status: 404, code: 'not_found' });
      }
    });
    await registerMetaRoutes(app);
  });

  async function registerMetaRoutes(app: Parameters<FastifyPluginAsyncTypebox>[0]) {
    // Import Meta connectors from integrations package
    const { MetaGraphClient, MetaOAuthConnector, MetaWebhookVerifier } =
      await import('@mjolnir/integrations');

    // Initialize Meta connectors
    const graphClient = new MetaGraphClient({
      get appId() {
        return config.META_APP_ID;
      },
      get appSecret() {
        return config.META_APP_SECRET;
      },
      get version() {
        return config.META_GRAPH_VERSION || 'v23.0';
      },
      logger: app.loggers.logger,
      fetch: (url, init) => safeFetch(url, init),
    });

    const metaOAuthConnector = new MetaOAuthConnector({
      get appId() {
        return config.META_APP_ID;
      },
      get appSecret() {
        return config.META_APP_SECRET;
      },
      get graphVersion() {
        return config.META_GRAPH_VERSION || 'v23.0';
      },
      get loginConfigId() {
        return config.META_LOGIN_CONFIG_ID || '';
      },
      get waEmbeddedSignupConfigId() {
        return config.META_WA_EMBEDDED_SIGNUP_CONFIG_ID || '';
      },
      graphClient,
    });

    const webhookVerifier = new MetaWebhookVerifier({
      get verifyToken() {
        return config.META_WEBHOOK_VERIFY_TOKEN || '';
      },
      get appSecret() {
        return config.META_APP_SECRET;
      },
    });

    // --- OAuth flow ---------------------------------------------------------------

    app.get(
      '/v1/integrations/meta/authorize',
      {
        config: { session: true },
        schema: {
          tags: ['integrations'],
          summary: 'Start Meta OAuth flow',
          querystring: AuthorizeQuery,
          response: { 302: Type.Null(), ...errorResponses },
        },
      },
      async (request, reply) => {
        const { type } = request.query;

        // Validate channel type
        if (!['whatsapp', 'facebook', 'instagram'].includes(type)) {
          throw new AppError({
            status: 400,
            code: 'invalid_channel_type',
            detail: `Channel type must be whatsapp, facebook, or instagram, got ${type}`,
          });
        }

        const redirectUri = `${config.APP_API_URL}/v1/integrations/meta/callback`;
        const authorizeUrl = await generateAuthorizeUrl(
          metaOAuthConnector,
          request.ctx.tenant.id,
          redirectUri,
          config.SECURITY_STATE_SECRET,
          app.stores.cache,
        );

        return reply.code(302).redirect(authorizeUrl);
      },
    );

    app.get(
      '/v1/integrations/meta/callback',
      {
        // Meta redirects here at a single fixed APP_API_URL, never a tenant subdomain or path, so
        // the request carries no tenant hint; the tenant travels in the signed `state` instead.
        config: { public: true, tenant: false },
        schema: {
          tags: ['integrations'],
          summary: 'Meta OAuth callback',
          querystring: CallbackQuery,
          response: { 302: Type.Null(), ...errorResponses },
        },
      },
      async (request, reply) => {
        const { code, state, error, error_description } = request.query;

        if (error) {
          // OAuth error from Meta
          const detail = error_description || error;
          throw new AppError({
            status: 400,
            code: 'oauth_denied',
            detail: `Meta OAuth failed: ${detail}`,
          });
        }

        if (!code || !state) {
          throw new AppError({
            status: 400,
            code: 'invalid_callback',
            detail: 'Missing code or state',
          });
        }

        // Validate state and extract tenant context
        const stateData = await validateOAuthState(
          state,
          config.SECURITY_STATE_SECRET,
          app.stores.cache,
        );
        const redirectUri = `${config.APP_API_URL}/v1/integrations/meta/callback`;

        // Exchange code for token and assets
        const { token, assets } = await exchangeCodeForAssets(
          metaOAuthConnector,
          code,
          redirectUri,
        );

        // Store token in session for asset selection step
        const sessionData = {
          token,
          assets,
          tenantId: stateData.tenantId,
          expiresAt: Date.now() + 15 * 60 * 1000, // 15 minute window
        };
        const sessionToken = Buffer.from(JSON.stringify(sessionData)).toString('base64');

        // Redirect to asset selection UI in panel
        const panelRedirect = `${config.APP_URL}/integrations/meta/select-assets?session=${sessionToken}`;
        return reply.code(302).redirect(panelRedirect);
      },
    );

    app.post(
      '/v1/integrations/meta/assets/select',
      {
        config: { session: true },
        schema: {
          tags: ['integrations'],
          summary: 'Create channels from selected Meta assets',
          body: SelectAssetsBody,
          response: { 201: Type.Array(ref(Channel)), ...errorResponses },
        },
      },
      async (request, reply) => {
        const { sessionToken, selectedAssets } = request.body;

        let sessionData;
        try {
          const decoded = Buffer.from(sessionToken, 'base64').toString('utf-8');
          sessionData = JSON.parse(decoded);
        } catch {
          throw new AppError({
            status: 400,
            code: 'invalid_session',
            detail: 'Session token invalid or expired',
          });
        }

        if (Date.now() > sessionData.expiresAt) {
          throw new AppError({
            status: 400,
            code: 'session_expired',
            detail: 'OAuth session expired; please start over',
          });
        }

        if (sessionData.tenantId !== request.ctx.tenant.id) {
          throw new AppError({
            status: 403,
            code: 'tenant_mismatch',
            detail: 'Session tenant does not match current tenant',
          });
        }

        // Create channels
        if (!app.data) {
          throw new AppError({ status: 503, code: 'service_unavailable' });
        }
        const channels = await selectAssets(
          request.ctx,
          metaOAuthConnector,
          sessionData.token,
          selectedAssets,
          app.data.keys,
          app.data.system,
        );

        return reply.code(201).send(channels.map(serializeChannel));
      },
    );

    // --- Webhooks ----------------------------------------------------------------
    //
    // Fastify's default JSON parser consumes the body before a handler can see the exact bytes
    // the provider signed (spec §13.4), so this child scope captures the raw buffer itself and
    // parses it with `secure-json-parse` (the same prototype-pollution guard behind Fastify's own
    // default parser) instead of weakening body parsing for the OAuth/channel routes above, which
    // never see raw provider-signed bytes.
    await app.register(async (webhookApp) => {
      webhookApp.addContentTypeParser(
        'application/json',
        { parseAs: 'buffer' },
        (request, body: Buffer, done) => {
          request.rawBody = body;
          try {
            done(null, secureJsonParse(body));
          } catch (err) {
            done(err as Error, undefined);
          }
        },
      );

      webhookApp.get(
        '/webhooks/meta',
        {
          config: { public: true },
          schema: {
            tags: ['webhooks'],
            summary: 'Meta webhook subscription challenge',
            querystring: Type.Object({
              'hub.mode': Type.String(),
              'hub.verify_token': Type.String(),
              'hub.challenge': Type.String(),
            }),
            response: { 200: Type.String() },
          },
        },
        async (request) => {
          const params = request.query as Record<string, string>;
          if (params['hub.mode'] === 'subscribe') {
            const challenge = webhookVerifier.verifyChallenge(params);
            if (!challenge) {
              throw new AppError({ status: 401, code: 'invalid_token' });
            }
            return challenge;
          }
          throw new AppError({ status: 400, code: 'invalid_request' });
        },
      );

      webhookApp.post(
        '/webhooks/meta',
        {
          config: { public: true, rateLimit: { max: 10000, timeWindow: 60_000 } },
          schema: {
            tags: ['webhooks'],
            summary: 'Receive Meta webhook events (messages, status updates, etc.)',
            response: { 200: Type.Object({ ok: Type.Boolean() }), ...errorResponses },
          },
        },
        async (request) => {
          // Verify webhook signature
          const signature = request.headers['x-hub-signature-256'] as string | undefined;
          const rawBody = request.rawBody ? request.rawBody.toString('utf8') : '';

          if (!verifyWebhookSignature(rawBody, signature, config.META_APP_SECRET)) {
            throw new AppError({ status: 401, code: 'invalid_signature' });
          }

          if (!app.data) {
            throw new AppError({ status: 503, code: 'service_unavailable' });
          }
          const system = app.data.system;

          // This route has no session and no tenant hint: the tenant is never taken from the
          // client (CLAUDE.md rule 3). Each entry's provider asset id is resolved against
          // `channelRoutes` (platform DB) to find the tenant/channel that actually owns it.
          const payload = request.body as { entry?: Array<{ id: string; changes?: unknown[] }> };
          if (payload.entry) {
            for (const entry of payload.entry) {
              const route = await getChannelRouteByExternalId(system.read, entry.id);
              if (!route) {
                app.loggers.logger.warn(
                  { externalId: entry.id },
                  'Meta webhook for unrouted asset id; dropping',
                );
                continue;
              }

              // Dedupe retried deliveries (spec §13.4) before enqueueing.
              const externalEventId = deriveWebhookEventId(entry as Record<string, unknown>);
              if (await webhookEventExists(system.write, 'meta', externalEventId)) {
                continue;
              }
              await insertWebhookEvent(system.write, {
                provider: 'meta',
                externalEventId,
                tenantId: route.tenantId,
              });

              await app.stores.queue.enqueue(
                'webhooks',
                {
                  name: 'webhooks.meta',
                  tenantId: route.tenantId,
                  payload: { tenantId: route.tenantId, channelId: route.tenantChannelId, entry },
                  actor: { actorType: 'system' },
                },
                { singletonKey: `webhooks.meta:${externalEventId}` },
              );
            }
          }

          return { ok: true };
        },
      );

      webhookApp.get(
        '/webhooks/meta/deauthorize',
        {
          config: { public: true },
          schema: {
            tags: ['webhooks'],
            summary: 'Meta deauth webhook challenge',
            querystring: Type.Object({
              'hub.mode': Type.String(),
              'hub.verify_token': Type.String(),
              'hub.challenge': Type.String(),
            }),
            response: { 200: Type.String() },
          },
        },
        async (request) => {
          const params = request.query as Record<string, string>;
          if (params['hub.mode'] === 'subscribe') {
            const challenge = webhookVerifier.verifyChallenge(params);
            if (!challenge) {
              throw new AppError({ status: 401, code: 'invalid_token' });
            }
            return challenge;
          }
          throw new AppError({ status: 400, code: 'invalid_request' });
        },
      );

      webhookApp.post(
        '/webhooks/meta/deauthorize',
        {
          config: { public: true },
          schema: {
            tags: ['webhooks'],
            summary: 'Handle Meta app deauthorization',
            response: { 200: Type.Object({ ok: Type.Boolean() }), ...errorResponses },
          },
        },
        async (request) => {
          // Verify signature
          const signature = request.headers['x-hub-signature-256'] as string | undefined;
          const rawBody = request.rawBody ? request.rawBody.toString('utf8') : '';

          if (!verifyWebhookSignature(rawBody, signature, config.META_APP_SECRET)) {
            throw new AppError({ status: 401, code: 'invalid_signature' });
          }

          if (!app.data) {
            throw new AppError({ status: 503, code: 'service_unavailable' });
          }
          const system = app.data.system;

          // Same tenantless contract as the main webhook (CLAUDE.md rule 3): the tenant is
          // resolved from the deauthorized asset id, never taken from the client.
          const payload = request.body as { entry?: Array<{ id: string }> };
          if (payload.entry) {
            for (const entry of payload.entry) {
              const route = await getChannelRouteByExternalId(system.read, entry.id);
              if (!route) {
                app.loggers.logger.warn(
                  { externalId: entry.id },
                  'Meta deauthorize webhook for unrouted asset id; dropping',
                );
                continue;
              }

              const externalEventId = deriveWebhookEventId(entry as Record<string, unknown>);
              if (await webhookEventExists(system.write, 'meta', externalEventId)) {
                continue;
              }
              await insertWebhookEvent(system.write, {
                provider: 'meta',
                externalEventId,
                tenantId: route.tenantId,
              });

              await app.stores.queue.enqueue(
                'webhooks',
                {
                  name: 'webhooks.meta.deauthorize',
                  tenantId: route.tenantId,
                  payload: { tenantId: route.tenantId, externalId: entry.id },
                  actor: { actorType: 'system' },
                },
                { singletonKey: `webhooks.meta.deauthorize:${externalEventId}` },
              );
            }
          }

          return { ok: true };
        },
      );

      webhookApp.get(
        '/webhooks/meta/data-deletion',
        {
          config: { public: true },
          schema: {
            tags: ['webhooks'],
            summary: 'Meta data deletion webhook challenge',
            querystring: Type.Object({
              'hub.mode': Type.String(),
              'hub.verify_token': Type.String(),
              'hub.challenge': Type.String(),
            }),
            response: { 200: Type.String() },
          },
        },
        async (request) => {
          const params = request.query as Record<string, string>;
          if (params['hub.mode'] === 'subscribe') {
            const challenge = webhookVerifier.verifyChallenge(params);
            if (!challenge) {
              throw new AppError({ status: 401, code: 'invalid_token' });
            }
            return challenge;
          }
          throw new AppError({ status: 400, code: 'invalid_request' });
        },
      );

      webhookApp.post(
        '/webhooks/meta/data-deletion',
        {
          config: { public: true },
          schema: {
            tags: ['webhooks'],
            summary: 'Handle Meta data deletion requests (GDPR)',
            response: {
              200: Type.Object({
                confirmation_code: Type.String(),
              }),
              ...errorResponses,
            },
          },
        },
        async (request) => {
          // Verify signature
          const signature = request.headers['x-hub-signature-256'] as string | undefined;
          const rawBody = request.rawBody ? request.rawBody.toString('utf8') : '';

          if (!verifyWebhookSignature(rawBody, signature, config.META_APP_SECRET)) {
            throw new AppError({ status: 401, code: 'invalid_signature' });
          }

          if (!app.data) {
            throw new AppError({ status: 503, code: 'service_unavailable' });
          }
          const system = app.data.system;

          // The confirmation code has no tenant dependency and must be returned synchronously
          // (Meta expects it in this response); the audited side effect runs in a job once the
          // tenant owning each asset id is resolved, same tenantless contract as the main webhook.
          const confirmationCode = generateDataDeletionConfirmationCode();

          const payload = request.body as { entry?: Array<{ id: string }> };
          if (payload.entry) {
            for (const entry of payload.entry) {
              const route = await getChannelRouteByExternalId(system.read, entry.id);
              if (!route) {
                app.loggers.logger.warn(
                  { externalId: entry.id },
                  'Meta data deletion webhook for unrouted asset id; dropping',
                );
                continue;
              }

              const externalEventId = deriveWebhookEventId(entry as Record<string, unknown>);
              if (await webhookEventExists(system.write, 'meta', externalEventId)) {
                continue;
              }
              await insertWebhookEvent(system.write, {
                provider: 'meta',
                externalEventId,
                tenantId: route.tenantId,
              });

              await app.stores.queue.enqueue(
                'webhooks',
                {
                  name: 'webhooks.meta.data_deletion',
                  tenantId: route.tenantId,
                  payload: { tenantId: route.tenantId, userId: entry.id },
                  actor: { actorType: 'system' },
                },
                { singletonKey: `webhooks.meta.data_deletion:${externalEventId}` },
              );
            }
          }

          return { confirmation_code: confirmationCode };
        },
      );
    });
  }
};

export default integrationsRoutes;
