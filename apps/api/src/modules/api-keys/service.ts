/**
 * API keys (spec §9.5): `<prefix>_<tenant-slug>_<32 base62 chars>`, shown once on creation,
 * stored as a SHA-256, scoped to a subset of the creator's permissions, revocable. Creation and
 * revocation require a recent step-up.
 */
import { randomBytes } from 'node:crypto';

import type { FastifyRequest } from 'fastify';

import { sha256 } from '@mjolnir/crypto';
import {
  isPermission,
  type ApiKey,
  type CreateApiKeyBody,
  type CreatedApiKey,
} from '@mjolnir/schemas';

import {
  findApiKeyById,
  insertApiKey,
  listApiKeys as listRows,
  revokeApiKey,
  toApiKey,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const SECRET_LENGTH = 32;
/** Characters of the secret kept for display (the column allows 16). */
const PREFIX_LENGTH = 8;

/** 32 characters of base62 from rejection-sampled random bytes (no modulo bias). */
export function randomSecret(): string {
  let out = '';
  while (out.length < SECRET_LENGTH) {
    for (const byte of randomBytes(SECRET_LENGTH)) {
      // 248 = 4 * 62: the largest multiple of the alphabet size that fits in a byte.
      if (byte < 248) out += ALPHABET[byte % ALPHABET.length];
      if (out.length === SECRET_LENGTH) break;
    }
  }
  return out;
}

/** Scopes must be catalog permissions the caller holds (a key never exceeds its creator). */
function validateScopes(ctx: RequestContext, scopes: string[]): string[] {
  const errors: { path: string; code: string; message: string }[] = [];
  scopes.forEach((scope, index) => {
    if (!isPermission(scope)) {
      errors.push({ path: `/body/scopes/${index}`, code: 'unknown', message: scope });
    } else if (!ctx.permissions.has(scope)) {
      errors.push({ path: `/body/scopes/${index}`, code: 'not_held', message: scope });
    }
  });
  if (errors.length > 0) throw new AppError({ status: 422, code: 'invalid_permission', errors });
  return [...new Set(scopes)].sort();
}

export async function list(request: FastifyRequest): Promise<ApiKey[]> {
  return (await listRows(request.ctx.db.read)).map(toApiKey);
}

export async function create(
  request: FastifyRequest,
  prefix: string,
  body: CreateApiKeyBody,
): Promise<CreatedApiKey> {
  const ctx = request.ctx;
  ctx.requireStepUp();
  const scopes = validateScopes(ctx, body.scopes);
  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path: '/body/expiresAt', code: 'past', message: 'must be in the future' }],
    });
  }
  const secret = randomSecret();
  const key = `${prefix}_${ctx.tenant.slug}_${secret}`;
  const row = await ctx.db.transaction(async (tx) => {
    const inserted = await insertApiKey(tx, {
      name: body.name,
      prefix: secret.slice(0, PREFIX_LENGTH),
      keyHash: sha256(key),
      scopes,
      createdBy: ctx.principal.kind === 'user' ? ctx.principal.id : null,
      expiresAt,
    });
    await ctx.audit({
      action: 'apikeys.create',
      entityType: 'api_key',
      entityId: inserted.id,
      after: toApiKey(inserted),
    });
    return inserted;
  });
  return { ...toApiKey(row), key };
}

export async function revoke(request: FastifyRequest, id: string): Promise<void> {
  const ctx = request.ctx;
  ctx.requireStepUp();
  const row = await findApiKeyById(ctx.db.read, id);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  if (row.revokedAt)
    throw new AppError({ status: 409, code: 'conflict', detail: 'already revoked' });
  const now = new Date();
  await ctx.db.transaction(async (tx) => {
    if (!(await revokeApiKey(tx, row.id, now))) {
      throw new AppError({ status: 409, code: 'conflict', detail: 'already revoked' });
    }
    await ctx.audit({
      action: 'apikeys.revoke',
      entityType: 'api_key',
      entityId: row.id,
      before: toApiKey(row),
      after: toApiKey({ ...row, revokedAt: now }),
    });
  });
}
