/**
 * Request ids (spec §4.5 step 2, §10.5): a client-supplied `X-Request-Id` is honoured when it is
 * at most 64 characters of `[A-Za-z0-9-]`, otherwise a UUID is generated. The id is echoed on
 * every response and is the `requestId` field of every log line of the request.
 */
import { randomUUID } from 'node:crypto';

import type { FastifyPluginAsync, RawRequestDefaultExpression } from 'fastify';
import fp from 'fastify-plugin';

export const REQUEST_ID_HEADER = 'x-request-id';
const VALID_REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;

/** Fastify `genReqId` option. */
export function genReqId(req: RawRequestDefaultExpression): string {
  const supplied = req.headers[REQUEST_ID_HEADER];
  const value = Array.isArray(supplied) ? supplied[0] : supplied;
  return value && VALID_REQUEST_ID.test(value) ? value : randomUUID();
}

const requestIdPlugin: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });
};

export default fp(requestIdPlugin, { name: 'request-id' });
