# Restore from a backup

The starter does not take backups; it assumes your database tooling does. This runbook covers
what a dump must contain and how to plug a restored database back into Cleft Care EMR. Commands shown
are for Postgres; MariaDB equivalents use `mysqldump` and `mysql` respectively (see notes below).

## What to back up

- **System database** (`DB_URL`): the tenant registry, platform users, platform audit log,
  jobs and, in single-tenant mode, all tenant data.
- **Every tenant database** (multi-tenant mode): list them from the registry and dump each one.

### Postgres

```bash
pg_dump -Fc "$DB_URL" -f system.dump
psql "$DB_URL" -Atc "select slug from tenants where status <> 'deleted'" | while read slug; do
  pg_dump -Fc "postgres://…/mj_t_${slug}" -f "tenant-${slug}.dump"   # managed databases
done
```

### MariaDB

```bash
mysqldump --single-transaction --quick "$(dsn_to_mysql_args "$DB_URL")" > system.dump
mysql "$(dsn_to_mysql_args "$DB_URL")" -Ne "select slug from tenants where status <> 'deleted'" | while read slug; do
  mysqldump --single-transaction --quick "$(dsn_to_mysql_args "$DB_URL" mj_t_"$slug")" > "tenant-${slug}.dump"
done
```

External tenant databases live wherever their DSN points; dump them there.

- **Encryption keys.** Dumps contain `*_enc` columns (tenant DSNs, OAuth tokens, MFA secrets,
  API key hashes) that are only readable with the `SECURITY_ENCRYPTION_KEYS` in
  `mjolnir.config`. Keep the config with the backup or the encrypted columns are lost.
- **Files.** Uploaded files are in the storage driver (local directory or S3), not in the
  database; back them up alongside.

## Restore the system database

1. Stop the API and the worker (`./script/service.sh stop api worker`).
2. Restore the dump:
   - **Postgres:** `pg_restore --clean --if-exists -d "$DB_URL" system.dump`
   - **MariaDB:** `mysql $(dsn_to_mysql_args "$DB_URL") < system.dump`
3. `pnpm db:migrate:system` (a dump from an older build is brought up to date).
4. Start the services. Sessions are stored in the database or Redis, so users may have to
   sign in again.

## Restore one tenant database

1. Suspend the tenant from *Tenants → tenant → Suspend* so nobody writes during the restore.
2. Restore the dump into the target database:
   - **Postgres:** `pg_restore --clean --if-exists -d "postgres://…/mj_t_<slug>" tenant-<slug>.dump`
   - **MariaDB:** `mysql $(dsn_to_mysql_args "$DB_URL" mj_t_<slug>) < tenant-<slug>.dump`
3. If the tenant row still exists and the DSN is unchanged, nothing else is needed. Otherwise
   register the restored database:
   - **Different server or DSN:** update the encrypted DSN with a short script that uses
     `packages/crypto` with the AAD `tenants|db_url_enc|<tenant id>` and writes
     `tenants.db_url_enc` (the panel never edits the primary DSN on purpose), or
   - **Registry row lost:** create the tenant again from the wizard as *external* with the
     restored DSN. *Test* must report that the database *already holds a Cleft Care EMR schema*;
     provisioning then skips seeding and only migrates.
4. `pnpm db:migrate:tenants --tenant <slug>` and `pnpm db:status --tenant <slug>` to confirm
   the schema version matches the build.
5. Restore the tenant from the panel. Sessions of the tenant were revoked by the suspension.

## Checks

- `/platform/health/tenants` (or *Tenants → Tenant health → Check now*) shows every database
  reachable and at the required schema version.
- The tenant audit log shows the `tenant.suspend` / `tenant.restore` pair with your platform
  user as actor.
