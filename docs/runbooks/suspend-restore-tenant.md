# Suspend, restore and delete a tenant

All actions live on the tenant page of the platform panel (or the matching
`POST /platform/tenants/:id/{suspend,restore}` and `DELETE /platform/tenants/:id`) and need
`platform.tenants.write` (`platform.tenants.delete` for deletion) plus a step-up (spec §6.5).

## Suspend

Effects, immediately:

- every session of the tenant is revoked (`SessionStore.deleteByTenant`) and its impersonation
  sessions end (`impersonation.end` with reason `tenant_suspended`);
- requests of the tenant answer `423 tenant_suspended`; the panel shows the localized
  suspended page;
- API keys of the tenant stop working;
- the scheduler skips the tenant (no cron fan-out, no routine runs, §12.6) and jobs already
  queued for it are skipped by their handlers.

The database is untouched.

## Restore

The tenant becomes `active`, its registry cache entry is refreshed and the scheduler recomputes
`next_run_at` forward from now for its crons and routines, so missed runs are **not** replayed
(§12.6). Users sign in again; sessions revoked by the suspension are gone.

## Delete

Deletion is soft: the tenant becomes `deleting`, its sessions and impersonations end and it
disappears from the platform lists. The cron `tenants.maintenance` (daily) enqueues
`tenant.deprovision` 30 days later, which:

- drops the managed database and role through `DB_ADMIN_URL` (external databases are never
  dropped; only the DSN is forgotten);
- deletes the tenant's `tenant_cron_state` rows and its scheduler cache entry;
- clears both DSNs and the owner email and marks the tenant `deleted`.

Take a dump before deleting if the data may be needed (`restore-from-backup.md`); the starter
does not dump automatically. The 30-day grace period is fixed in code; running
`tenants.maintenance` earlier from *Platform jobs* purges only tenants whose grace period has
already elapsed.
