# Provision a tenant

Only in `TENANCY_MODE=multi`, by a platform user with `platform.tenants.provision`
(spec §6.5).

## From the panel

*Tenants → New tenant*:

| Field | Notes |
|---|---|
| Slug | `[a-z0-9-]`, 3–63 chars, not in `platform.tenancy.reserved_slugs` (*Settings › Security*, system tenant), immutable. Becomes `/site/<slug>` or `<slug>.APP_BASE_DOMAIN`. |
| Name, default locale | Editable later. |
| Owner email | Receives the owner invitation through the platform SMTP once provisioning succeeds; no user is created before that. |
| Database | **Managed**: the platform creates `TENANCY_DB_NAME_PREFIX<slug>` and a dedicated role through `DB_ADMIN_URL`. **External**: paste the DSN of an existing database; *Test* reports whether it is empty, already holds a Cleft Care EMR schema (and its version) or foreign tables, and whether the role may create tables. |
| Read-only replica | Optional DSN, see `enable-readonly-replica.md`. |

Submitting returns `202` and opens the tenant page, which polls the provisioning run.

## What the worker does

Job `tenant.provision`, queue `tenant`, one row per step in `tenant_migration_runs`:

```
validate → create_db → store_dsn → migrate → seed → create_owner → activate
```

Each step is idempotent: `create_db` skips an existing database, `migrate` applies only the
pending migrations, `create_owner` re-sends the invitation if it already exists. A failure
leaves the tenant in `provisioning` with the failed step on the tenant page:

- **Retry** (`POST /platform/tenants/:id/retry`) resumes from that step.
- **Abort** (`POST /platform/tenants/:id/abort`) discards the tenant and drops the managed
  database created so far (external databases are never touched).

## Without the panel

```
curl -X POST "$APP_API_URL/platform/tenants" -H "X-Tenant: admin" -H "Cookie: mj_sid=…" \
  -H "Content-Type: application/json" \
  -d '{"slug":"acme","name":"Acme","ownerEmail":"owner@acme.test","dbMode":"managed"}'
```

`pnpm db:status --tenant acme` shows the schema version once the tenant is `active`;
`pnpm db:migrate:tenants --tenant acme` migrates one tenant by hand.

## Checks after provisioning

- The tenant page shows `active`, schema version = required version, one succeeded
  `provision` run.
- *Tenants → Check now* reports the database reachable.
- The owner receives the invitation and accepts it at `/site/<slug>/` (or the subdomain).
