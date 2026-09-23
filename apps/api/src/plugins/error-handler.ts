/**
 * Problem Details error handler (spec §10.3, §17.2). Every error leaves the API as
 * `application/problem+json` with a stable `code` and the `requestId`; 5xx responses never expose
 * internals and are logged at `error` with the stack, 4xx responses are logged at `info`.
 */
import type { FastifyError, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

import { DEFAULT_LOCALE } from '@mjolnir/i18n';

import { t } from '../lib/i18n.js';
import {
  AppError,
  PROBLEM_CONTENT_TYPE,
  isAppError,
  type FieldError,
  type MessageParams,
} from '../lib/problem.js';

/** Fastify/HTTP status → problem `code` for errors raised by the framework itself. */
const STATUS_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  422: 'validation_failed',
  429: 'rate_limited',
  503: 'service_unavailable',
};

interface ValidationItem {
  instancePath?: string;
  keyword?: string;
  message?: string;
  params?: Record<string, unknown> & { missingProperty?: string; additionalProperty?: string };
}

/** Ajv keyword params → catalog placeholders (`validation.<keyword>`, spec §15.2). */
function messageParams(params: Record<string, unknown> | undefined): MessageParams {
  const out: MessageParams = {};
  for (const [name, value] of Object.entries(params ?? {})) {
    if (typeof value === 'string' || typeof value === 'number') out[name] = value;
    else if (Array.isArray(value)) out[name] = value.map(String).join(', ');
  }
  return out;
}

function validationErrors(error: FastifyError): FieldError[] {
  const context = error.validationContext ?? 'body';
  const items = (error.validation ?? []) as ValidationItem[];
  return items.map((item) => {
    let path = `/${context}${item.instancePath ?? ''}`;
    if (item.params?.missingProperty) path += `/${item.params.missingProperty}`;
    if (item.params?.additionalProperty) path += `/${item.params.additionalProperty}`;
    return {
      path,
      code: item.keyword ?? 'invalid',
      message: item.message ?? 'invalid value',
      params: messageParams(item.params),
    };
  });
}

/** Maps anything thrown inside a route to an `AppError`. */
export function toAppError(error: unknown): AppError {
  if (isAppError(error)) return error;
  const fastifyError = error as Partial<FastifyError> & { statusCode?: number };
  if (Array.isArray(fastifyError.validation)) {
    const errors = validationErrors(fastifyError as FastifyError);
    return new AppError({
      status: 422,
      code: 'validation_failed',
      detailKey: 'validation_failed',
      detailParams: { count: errors.length },
      errors,
      cause: error,
    });
  }
  const status = fastifyError.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const code = STATUS_CODES[status] ?? 'bad_request';
    return new AppError({
      status,
      code,
      ...(fastifyError.message ? { detail: fastifyError.message } : {}),
      cause: error,
    });
  }
  return new AppError({ status: 500, code: 'internal_error', cause: error });
}

function sendProblem(error: AppError, request: FastifyRequest, reply: FastifyReply): FastifyReply {
  const problem = error.toProblem(request.id, request.url);
  // The catalog title in the request locale wins over the English default (spec §10.3, §15.2);
  // `request.ctx` is missing only for errors raised before the ctx plugin ran.
  const locale = request.ctx?.locale ?? DEFAULT_LOCALE;
  const localized = t(locale, 'errors', error.code);
  if (localized !== error.code) problem.title = localized;
  if (error.detailKey) {
    const detail = t(locale, 'errors', `details.${error.detailKey}`, error.detailParams);
    if (detail !== `details.${error.detailKey}`) problem.detail = detail;
  }
  if (error.errors && problem.errors) {
    // Field messages come from the `validation` catalog keyed by the Ajv keyword; unknown codes
    // keep the message the module supplied.
    problem.errors = error.errors.map((field) => {
      const message = t(locale, 'validation', field.code, field.params);
      return {
        path: field.path,
        code: field.code,
        message: message === field.code ? field.message : message,
      };
    });
  }
  if (error.headers) reply.headers(error.headers);
  return reply.status(error.status).type(PROBLEM_CONTENT_TYPE).send(problem);
}

const errorHandlerPlugin: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, request, reply) => {
    const appError = toAppError(error);
    if (appError.status >= 500) {
      request.log.error(
        { err: appError.cause ?? appError, code: appError.code, status: appError.status },
        'request failed',
      );
    } else {
      request.log.info(
        { code: appError.code, status: appError.status, detail: appError.detail },
        'request rejected',
      );
    }
    return sendProblem(appError, request, reply);
  });

  app.setNotFoundHandler((request, reply) => {
    const error = new AppError({
      status: 404,
      code: 'not_found',
      detail: `route ${request.method} ${request.url} not found`,
    });
    request.log.info({ code: error.code, status: 404 }, 'request rejected');
    return sendProblem(error, request, reply);
  });
};

export default fp(errorHandlerPlugin, { name: 'error-handler' });
