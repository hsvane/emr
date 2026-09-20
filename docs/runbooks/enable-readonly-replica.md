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
