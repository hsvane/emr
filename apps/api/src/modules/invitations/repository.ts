/**
 * `invitations` access (spec §9.3, §11.1). Only the SHA-256 of the link secret is stored.
 */
import { and, desc, eq, gt, isNull } from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import { invitations } from '@mjolnir/db/schema/tenant';
import { affectedRows } from '@mjolnir/db/sql';
import type { Invitation } from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';

export type InvitationRow = typeof invitations.$inferSelect;

export function toInvitation(row: InvitationRow): Invitation {
  return {
    id: row.id,
    email: row.email,
    roleId: row.roleId,
    invitedBy: row.invitedBy,
    expiresAt: iso(row.expiresAt),
    acceptedAt: isoOrNull(row.acceptedAt),
    createdAt: iso(row.createdAt),
  };
}

export async function listInvitations(db: Db): Promise<InvitationRow[]> {
  return db.select().from(invitations).orderBy(desc(invitations.createdAt), desc(invitations.id));
}

export async function findInvitationById(db: Db, id: string): Promise<InvitationRow | null> {
  const [row] = await db.select().from(invitations).where(eq(invitations.id, id)).limit(1);
  return row ?? null;
}

/** Pending (unaccepted, unexpired) invitation for an address, if any. */
export async function findPendingInvitationByEmail(
  db: Db,
  email: string,
  now: Date,
): Promise<InvitationRow | null> {
  const [row] = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.email, email),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, now),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function findUsableInvitation(
  db: Db,
  tokenHash: string,
  now: Date,
): Promise<InvitationRow | null> {
  const [row] = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.tokenHash, tokenHash),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, now),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertInvitation(
  db: Db,
  row: Pick<InvitationRow, 'email' | 'roleId' | 'tokenHash' | 'invitedBy' | 'expiresAt'>,
): Promise<InvitationRow> {
  const full: InvitationRow = { id: newId(), ...row, acceptedAt: null, createdAt: new Date() };
  await db.insert(invitations).values(full);
  return full;
}

/** Marks the invitation accepted; false when another request got there first. */
export async function acceptInvitationRow(db: Db, id: string, now: Date): Promise<boolean> {
  const result = await db
    .update(invitations)
    .set({ acceptedAt: now })
    .where(and(eq(invitations.id, id), isNull(invitations.acceptedAt)));
  return affectedRows(result) > 0;
}

export async function deleteInvitation(db: Db, id: string): Promise<void> {
  await db.delete(invitations).where(eq(invitations.id, id));
}
