/**
 * `/v1/files` (spec §11.5): list, upload (multipart), read, change visibility, signed URL, soft
 * delete; and `/files/<token>`, the public endpoint that serves objects of the `local` driver.
 *
 * `@fastify/multipart` is registered inside this plugin so the multipart parser and `request.file`
 * exist only here: every other route keeps the JSON body limit of the server.
 */
import multipart from '@fastify/multipart';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { TenantUnavailableError } from '@mjolnir/db';
import { FileRecord, Id, Paginated } from '@mjolnir/schemas';

import { FileListQuery, FileUrl, FileUrlQuery, TokenParams, UpdateFileBody } from './schemas.js';
import {
  contentDisposition,
  fileTokenCodec,
  filesCursor,
  get,
  list,
  remove,
  serve,
  setVisibility,
  upload,
  urlFor,
} from './service.js';
import { AppError } from '../../lib/problem.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });

/** Maximum of the `platform.storage.max_upload_mb` setting. */
const MAX_UPLOAD_CEILING_MB = 10_240;

const filesRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(FileUrl);
  const config = app.apiConfig.config;
  const codec = filesCursor(config.SECURITY_STATE_SECRET);
  const tokens = fileTokenCodec(config.SECURITY_STATE_SECRET);
  // The effective limit (tenant setting bounded by `platform.storage.max_upload_mb`, both live)
  // is applied per request in `upload()`; this is only the hard ceiling of the process, the
  // largest value that setting accepts.
  await app.register(multipart, {
    limits: { fileSize: MAX_UPLOAD_CEILING_MB * 1024 * 1024, files: 1, fields: 8 },
  });

  app.get(
    '/v1/files',
    {
      config: { permission: 'files.read' },
      schema: {
        tags: ['files'],
        summary: 'List files',
        querystring: FileListQuery,
        response: { 200: Paginated(ref(FileRecord)), ...errorResponses },
      },
    },
    async (request) => list(request.ctx.db.read, codec, request.query),
  );

  app.post(
    '/v1/files',
    {
      config: { permission: 'files.write' },
      schema: {
        tags: ['files'],
        summary: 'Upload a file (multipart/form-data: `file`, optional `visibility`)',
        consumes: ['multipart/form-data'],
        response: { 201: ref(FileRecord), ...errorResponses },
      },
    },
    async (request, reply) => reply.code(201).send(await upload(request, config)),
  );

  app.get(
    '/v1/files/:id',
    {
      config: { permission: 'files.read' },
      schema: {
        tags: ['files'],
        summary: 'Get a file record',
        params: IdParams,
        response: { 200: ref(FileRecord), ...errorResponses },
      },
    },
    async (request) => get(request.ctx, request.params.id),
  );

  app.patch(
    '/v1/files/:id',
    {
      config: { permission: 'files.write' },
      schema: {
        tags: ['files'],
        summary: 'Change the visibility of a file',
        params: IdParams,
        body: UpdateFileBody,
        response: { 200: ref(FileRecord), ...errorResponses },
      },
    },
    async (request) => setVisibility(request.ctx, request.params.id, request.body.visibility),
  );

  app.get(
    '/v1/files/:id/url',
    {
      config: { permission: 'files.read' },
      schema: {
        tags: ['files'],
        summary: 'Get a URL for a file (signed and time-limited unless the file is public)',
        params: IdParams,
        querystring: FileUrlQuery,
        response: { 200: ref(FileUrl), ...errorResponses },
      },
    },
    async (request) =>
      urlFor(request.ctx, { config, tokens }, request.params.id, request.query.disposition),
  );

  app.delete(
    '/v1/files/:id',
    {
      config: { permission: 'files.write' },
      schema: {
        tags: ['files'],
        summary: 'Delete a file (kept for 30 days, then purged)',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await remove(request.ctx, request.params.id);
      return reply.code(204).send(null);
    },
  );

  // The token names the tenant, so this route needs neither a session nor a tenant hint and
  // works in every tenancy mode and resolution topology. Every failure is 404 (`invalid_token`).
  app.get(
    '/files/:token',
    {
      config: { public: true, tenant: false },
      schema: {
        tags: ['files'],
        summary: 'Serve a file through a signed link',
        params: TokenParams,
        response: {
          200: Type.Unknown({ description: 'The file body' }),
          ...errorResponses,
        },
      },
    },
    async (request, reply) => {
      const notFound = () => new AppError({ status: 404, code: 'invalid_token' });
      const token = tokens.parse(request.params.token);
      if (!token) throw notFound();
      const data = app.data;
      if (!data) throw new AppError({ status: 503, code: 'service_unavailable' });
      const tenant = await data.tenants.resolve({ id: token.tenantId });
      if (!tenant) throw notFound();
      try {
        data.tenants.gate(tenant);
      } catch (err) {
        if (err instanceof TenantUnavailableError) throw notFound();
        throw err;
      }
      const db = (await data.tenants.routerFor(tenant)).forRequest();
      const served = await serve(db.read, app.storage, token);
      reply
        .header('content-type', served.row.mime)
        .header('content-length', String(served.row.size))
        .header(
          'content-disposition',
          contentDisposition(served.disposition, served.row.originalName),
        )
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', served.cacheControl);
      // SVG is served as an attachment already; the CSP makes anything inline inert too.
      reply.header('content-security-policy', "default-src 'none'; sandbox");
      return reply.send(served.stream);
    },
  );
};

export default filesRoutes;
