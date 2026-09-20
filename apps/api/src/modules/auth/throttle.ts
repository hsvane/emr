/**
 * Login throttling (spec §9.2, §9.8) on the platform table `auth_attempts`: one counter per
 * tenant and subject, where the subject is `email:<sha256(email)>` or `ip:<address>`. After
 * `SECURITY_LOGIN_MAX_ATTEMPTS` failures the subject is locked for
 * `SECURITY_LOGIN_LOCK_MINUTES`; the response stays a generic `invalid_credentials` with a
 * `Retry-After` header so that lockouts do not reveal whether the account exists.
 */
import { and, eq, inArray } from 'drizzle-orm';

import { sha256 } from '@mjolnir/crypto';
import { newId, type RequestDb } from '@mjolnir/db';
import { authAttempts } from '@mjolnir/db/schema/platform';

export interface ThrottlePolicy {
  maxAttempts: number;
  lockMinutes: number;
}

export function throttleSubjects(email: string, ip: string): string[] {
  return [`email:${sha256(email.trim().toLowerCase())}`, `ip:${ip}`];
}

/** The latest lock among the subjects, or null when none is locked at `now`. */
export async function lockedUntil(
  system: RequestDb,
  tenantId: string,
  subjects: string[],
  now: Date,
): Promise<Date | null> {
  const rows = await system.read
    .select({ lockedUntil: authAttempts.lockedUntil })
    .from(authAttempts)
    .where(and(eq(authAttempts.tenantId, tenantId), inArray(authAttempts.subject, subjects)));
  let latest: Date | null = null;
  for (const row of rows) {
    if (row.lockedUntil && row.lockedUntil > now && (!latest || row.lockedUntil > latest)) {
      latest = row.lockedUntil;
    }
  }
  return latest;
}

/**
 * Counts one failure for every subject and returns the lock that results, if any. Counters that
 * were locked in the past restart from one.
 */
export async function recordFailure(
  system: RequestDb,
  tenantId: string,
  subjects: string[],
  policy: ThrottlePolicy,
  now: Date,
): Promise<Date | null> {
  return system.transaction(async (tx) => {
    let lock: Date | null = null;
    for (const subject of subjects) {
      const [row] = await tx
        .select()
        .from(authAttempts)
        .where(and(eq(authAttempts.tenantId, tenantId), eq(authAttempts.subject, subject)))
        .limit(1);
      const expired = !!row?.lockedUntil && row.lockedUntil <= now;
      const attempts = row && !expired ? row.attempts + 1 : 1;
      const lockedAt =
        attempts >= policy.maxAttempts
          ? new Date(now.getTime() + policy.lockMinutes * 60_000)
          : null;
      if (row) {
        await tx
          .update(authAttempts)
          .set({ attempts, lockedUntil: lockedAt, updatedAt: now })
          .where(eq(authAttempts.id, row.id));
      } else {
        await tx.insert(authAttempts).values({
          id: newId(),
          tenantId,
          subject,
          attempts,
          lockedUntil: lockedAt,
          updatedAt: now,
        });
      }
      if (lockedAt && (!lock || lockedAt > lock)) lock = lockedAt;
    }
    return lock;
  });
}

/** A successful login clears the counters of its subjects. */
export async function clearFailures(
  system: RequestDb,
  tenantId: string,
  subjects: string[],
): Promise<void> {
  await system.write
    .delete(authAttempts)
    .where(and(eq(authAttempts.tenantId, tenantId), inArray(authAttempts.subject, subjects)));
}

export function retryAfterSeconds(until: Date, now: Date): number {
  return Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000));
}
