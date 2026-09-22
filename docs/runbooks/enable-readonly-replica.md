# Enable a read-only replica

Reads (`ctx.db.read`) go to a replica when one is configured; writes, transactions and
read-after-write always go to the primary (spec §7.3). A replica is optional per database.

## System database

1. Create a streaming replica of the system database with your Postgres tooling (the starter
   does not manage replication).
2. Add its DSN to `mjolnir.config`:

   ```
   DB_READONLY_URL=postgres://mjolnir_ro:…@replica.internal:5432/mjolnir
   ```

3. Run `./script/reconfigure.sh` and restart the API and the worker. `pnpm config:validate`
   fails when the DSN is malformed; `/health/ready` lists the replica as the `db-replica`
   dependency (a failing replica shows as `degraded`: reads fall back to the primary).

In single-tenant mode this is also the tenant database, so nothing else is needed.

## Tenant database (multi-tenant mode)

The replica DSN is stored per tenant, encrypted at rest (`tenants.db_readonly_url_enc`).

- **New tenant:** fill *Read-only replica* in the provisioning wizard. *Test* checks that the
  DSN is reachable before the tenant is created.
- **Existing tenant:** open *Tenants → tenant → Settings → Read-only replica*, paste the DSN
  and *Test* it, then save. The action needs step-up authentication and is audited as
  `tenant.update` in the platform audit log. Tick *Remove the read-only replica* and save to
  go back to primary-only reads.

Saving reopens the tenant pool in every API and worker process (the tenant registry cache is
invalidated), so no restart is needed.

The same can be done from the API:

```
PATCH /platform/tenants/{id}
{ "readonlyDsn": "postgres://…" }        # set
{ "readonlyDsn": null }                   # remove
```

## Caveats

- **Replication lag.** A read after a write in the *same request* is safe because it uses
  `ctx.db.write`, but a later request may still read a stale replica. Keep lag low and use
  the primary for anything that must be fresh (spec §7.3 lists the rules).
- Migrations, `pnpm db:status`, the health check (`/platform/health/tenants`) and the
  provisioning worker always use the primary.
- The replica user only needs `SELECT`; the DSN never appears in logs, responses or the panel.
- **The fallback isn't instantaneous.** `DbRouter` only starts routing reads to the primary
  *after* it has observed the replica failing — a health check (`GET /health/ready`, the 30s
  recheck after a previous failure, or the platform tenant health page) or a connection-error
  event from the replica's own pool. Nothing proactively probes the replica the instant a router
  is created, so a replica that is already down when a tenant pool opens (or right at API/worker
  boot) can cause the very first read against it to fail outright rather than silently falling
  back — the window is normally sub-second (the first request naturally triggers the pool's own
  error event) but is not zero. Boot-time code that must not depend on the replica at all should
  use `.primary` with a comment, the way `assertModeSwitchAllowed` does (`apps/api/src/main.ts`,
  `worker.ts`) since Stage 9's chaos test caught it defaulting to `.read` and crashing the whole
  process — a single request 500ing once during that race is an accepted tradeoff; a fatal boot
  crash from an optional dependency being down is not.
