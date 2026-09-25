/**
 * Tenant-table access of the auth flows (spec §9): users by email, password hashes, MFA methods,
 * challenges, recovery codes and password-reset tokens. Every function takes the `Db` it must
 * run on (`ctx.db.read`, `ctx.db.write` or the open transaction); nothing here reads a global.
 */
import { and, asc, desc, eq, gt, isNotNull, isNull } from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import {
  mfaChallenges,
  mfaMethods,
  mfaRecoveryCodes,
  passwordResets,
  users,
} from '@mjolnir/db/schema/tenant';
import { affectedRows } from '@mjolnir/db/sql';
import type { MfaMethod, MfaMethodType, User } from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';

export type UserRow = typeof users.$inferSelect;
export type MfaMethodRow = typeof mfaMethods.$inferSelect;
export type MfaChallengeRow = typeof mfaChallenges.$inferSelect;
export type MfaPurpose = MfaChallengeRow['purpose'];

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** `avatarUrl` is signed by the caller (`avatarUrls` in the users module). */
export function toUser(row: UserRow, avatarUrl: string | null): User {
  return {
    id: row.id,
    email: row.email,
    emailVerifiedAt: isoOrNull(row.emailVerifiedAt),
    name: row.name,
    locale: row.locale,
    timezone: row.timezone,
    status: row.status,
    lastLoginAt: isoOrNull(row.lastLoginAt),
    avatarUrl,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** A destination as shown to its owner: `j***@example.com`, `+34*******89`. */
export function maskDestination(type: MfaMethodType, destination: string | null): string | null {
  if (!destination) return null;
  if (type === 'email') {
    const at = destination.indexOf('@');
    if (at <= 0) return '***';
    return `${destination[0]}***${destination.slice(at)}`;
  }
  return `${destination.slice(0, 3)}${'*'.repeat(Math.max(0, destination.length - 5))}${destination.slice(-2)}`;
}

/** Destinations are always masked in the DTO; the raw value never leaves the repository. */
export function toMfaMethod(row: MfaMethodRow): MfaMethod {
  return {
    id: row.id,
    userId: row.userId,
    type: row.type,
    destination: maskDestination(row.type, row.destination),
    verifiedAt: isoOrNull(row.verifiedAt),
    isPrimary: row.isPrimary,
    createdAt: iso(row.createdAt),
  };
}

// --- users ----------------------------------------------------------------------------------

export async function findUserByEmail(db: Db, email: string): Promise<UserRow | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .limit(1);
  return row ?? null;
}

export async function findUserById(db: Db, id: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

export async function updateUser(
  db: Db,
  id: string,
  patch: Partial<
    Pick<
      UserRow,
      | 'name'
      | 'locale'
      | 'timezone'
      | 'passwordHash'
      | 'status'
      | 'lastLoginAt'
      | 'emailVerifiedAt'
      | 'avatarFileId'
    >
  >,
): Promise<void> {
  await db
    .update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, id));
}

// --- MFA methods ----------------------------------------------------------------------------

export async function listMfaMethods(db: Db, userId: string): Promise<MfaMethodRow[]> {
  return db
    .select()
    .from(mfaMethods)
    .where(eq(mfaMethods.userId, userId))
    .orderBy(desc(mfaMethods.isPrimary), asc(mfaMethods.createdAt));
}

/** Every method with a stored secret, across every user; used only by key rotation (§14.4). */
export async function listMfaMethodsWithSecret(db: Db): Promise<MfaMethodRow[]> {
  return db.select().from(mfaMethods).where(isNotNull(mfaMethods.secretEnc));
}

export async function findMfaMethod(
  db: Db,
  userId: string,
  id: string,
): Promise<MfaMethodRow | null> {
  const [row] = await db
    .select()
    .from(mfaMethods)
    .where(and(eq(mfaMethods.id, id), eq(mfaMethods.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function insertMfaMethod(
  db: Db,
  row: Pick<MfaMethodRow, 'id' | 'userId' | 'type' | 'secretEnc' | 'destination'>,
): Promise<MfaMethodRow> {
  const createdAt = new Date();
  const full: MfaMethodRow = {
    ...row,
    verifiedAt: null,
    isPrimary: false,
    lastUsedStep: null,
    createdAt,
  };
  await db.insert(mfaMethods).values(full);
  return full;
}

export async function updateMfaMethod(
  db: Db,
  id: string,
  patch: Partial<Pick<MfaMethodRow, 'verifiedAt' | 'isPrimary' | 'lastUsedStep' | 'secretEnc'>>,
): Promise<void> {
  await db.update(mfaMethods).set(patch).where(eq(mfaMethods.id, id));
}

export async function deleteMfaMethod(db: Db, id: string): Promise<void> {
  await db.delete(mfaMethods).where(eq(mfaMethods.id, id));
}

/** Removes unverified enrolments of `type` left behind by abandoned attempts. */
export async function deleteUnverifiedMfaMethods(
  db: Db,
  userId: string,
  type: MfaMethodRow['type'],
): Promise<void> {
  await db
    .delete(mfaMethods)
    .where(
      and(eq(mfaMethods.userId, userId), eq(mfaMethods.type, type), isNull(mfaMethods.verifiedAt)),
    );
}

// --- MFA challenges -------------------------------------------------------------------------

/** One active challenge per user and purpose (spec §9.4): creating a new one consumes the rest. */
export async function replaceChallenge(
  db: Db,
  row: Pick<MfaChallengeRow, 'userId' | 'methodId' | 'codeHash' | 'purpose' | 'expiresAt'>,
): Promise<MfaChallengeRow> {
  const now = new Date();
  await db
    .update(mfaChallenges)
    .set({ consumedAt: now })
    .where(
      and(
        eq(mfaChallenges.userId, row.userId),
        eq(mfaChallenges.purpose, row.purpose),
        isNull(mfaChallenges.consumedAt),
      ),
    );
  const full: MfaChallengeRow = {
    id: newId(),
    ...row,
    attempts: 0,
    consumedAt: null,
    createdAt: now,
  };
  await db.insert(mfaChallenges).values(full);
  return full;
}

export async function findActiveChallenge(
  db: Db,
  userId: string,
  methodId: string,
  purpose: MfaPurpose,
  now: Date,
): Promise<MfaChallengeRow | null> {
  const [row] = await db
    .select()
    .from(mfaChallenges)
    .where(
      and(
        eq(mfaChallenges.userId, userId),
        eq(mfaChallenges.methodId, methodId),
        eq(mfaChallenges.purpose, purpose),
        isNull(mfaChallenges.consumedAt),
        gt(mfaChallenges.expiresAt, now),
      ),
    )
    .orderBy(desc(mfaChallenges.createdAt))
    .limit(1);
  return row ?? null;
}

export async function updateChallenge(
  db: Db,
  id: string,
  patch: Partial<Pick<MfaChallengeRow, 'attempts' | 'consumedAt'>>,
): Promise<void> {
  await db.update(mfaChallenges).set(patch).where(eq(mfaChallenges.id, id));
}

// --- recovery codes -------------------------------------------------------------------------

export async function replaceRecoveryCodes(
  db: Db,
  userId: string,
  codeHashes: string[],
): Promise<void> {
  await db.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
  if (codeHashes.length === 0) return;
  const createdAt = new Date();
  await db
    .insert(mfaRecoveryCodes)
    .values(
      codeHashes.map((codeHash) => ({ id: newId(), userId, codeHash, usedAt: null, createdAt })),
    );
}

export async function countUnusedRecoveryCodes(db: Db, userId: string): Promise<number> {
  const rows = await db
    .select({ id: mfaRecoveryCodes.id })
    .from(mfaRecoveryCodes)
    .where(and(eq(mfaRecoveryCodes.userId, userId), isNull(mfaRecoveryCodes.usedAt)));
  return rows.length;
}

/** Marks the matching unused code as used; returns whether one matched. */
export async function consumeRecoveryCode(
  db: Db,
  userId: string,
  codeHash: string,
  now: Date,
): Promise<boolean> {
  const [row] = await db
    .select({ id: mfaRecoveryCodes.id })
    .from(mfaRecoveryCodes)
    .where(
      and(
        eq(mfaRecoveryCodes.userId, userId),
        eq(mfaRecoveryCodes.codeHash, codeHash),
        isNull(mfaRecoveryCodes.usedAt),
      ),
    )
    .limit(1);
  if (!row) return false;
  const result = await db
    .update(mfaRecoveryCodes)
    .set({ usedAt: now })
    .where(and(eq(mfaRecoveryCodes.id, row.id), isNull(mfaRecoveryCodes.usedAt)));
  return affectedRows(result) > 0;
}

// --- password resets ------------------------------------------------------------------------

export async function insertPasswordReset(
  db: Db,
  row: { userId: string; tokenHash: string; expiresAt: Date },
): Promise<void> {
  await db
    .insert(passwordResets)
    .values({ id: newId(), ...row, usedAt: null, createdAt: new Date() });
}

export async function findUsablePasswordReset(
  db: Db,
  tokenHash: string,
  now: Date,
): Promise<{ id: string; userId: string } | null> {
  const [row] = await db
    .select({ id: passwordResets.id, userId: passwordResets.userId })
    .from(passwordResets)
    .where(
      and(
        eq(passwordResets.tokenHash, tokenHash),
        isNull(passwordResets.usedAt),
        gt(passwordResets.expiresAt, now),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Single use: returns false when another request consumed the token first. */
export async function consumePasswordReset(db: Db, id: string, now: Date): Promise<boolean> {
  const result = await db
    .update(passwordResets)
    .set({ usedAt: now })
    .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt)));
  return affectedRows(result) > 0;
}
