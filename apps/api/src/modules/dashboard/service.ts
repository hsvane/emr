/**
 * The panel home (spec §16.1): counts and the latest audit entries, each section only when the
 * principal holds the permission of the underlying module, so the route itself needs a session.
 */
import type { Dashboard } from './schemas.js';
import type { RequestContext } from '../../lib/context.js';
import { listAuditEntries } from '../audit/repository.js';
import { countFiles } from '../files/repository.js';
import { countUsers } from '../users/repository.js';

const RECENT_AUDIT = 10;

export async function dashboard(ctx: RequestContext): Promise<Dashboard> {
  const db = ctx.db.read;
  const [users, files, audit] = await Promise.all([
    ctx.can('users.read') ? countUsers(db) : null,
    ctx.can('files.read') ? countFiles(db).then((total) => ({ total })) : null,
    ctx.can('audit.read') ? listAuditEntries(db, {}, { limit: RECENT_AUDIT }) : null,
  ]);
  return { users, files, audit: audit ? audit.slice(0, RECENT_AUDIT) : null };
}
