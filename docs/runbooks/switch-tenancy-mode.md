# Switch the tenancy mode

`TENANCY_MODE` chooses between one installation (`single`) and a platform of tenants (`multi`,
spec §6.1). Both modes use the same database layout: the system tenant `admin` always exists,
so switching is a configuration change, not a migration.

## single → multi

1. Edit `mjolnir.config`: `TENANCY_MODE=multi`, choose `TENANCY_RESOLUTION` (`path` needs
   nothing else; `subdomain`/`both` need `APP_BASE_DOMAIN`, a wildcard DNS record and a
   wildcard certificate, see `switch-resolution-topology.md`) and set `DB_ADMIN_URL` if
   tenants will get **managed** databases (a role allowed to `CREATE DATABASE`/`CREATE ROLE`).
2. `./script/reconfigure.sh` then `./script/service.sh restart`.
3. Check: the owner created in single mode already holds `platform_admin`, so the
   *Tenants* and *Platform jobs* entries appear in the navigation. In path mode the panel of
   the system tenant now lives under `/admin` (`/` redirects there); every existing session,
   API key, setting and file keeps working because the system tenant is the same row.
4. Provision the first tenant (`provision-tenant.md`).

## multi → single

The API refuses to boot in `single` mode while any non-system tenant is `active`,
`provisioning` or `suspended` (`assertModeSwitchAllowed`, spec §6.1): those tenants would be
unreachable. Delete them first (`suspend-restore-tenant.md`), wait for the purge or run
`tenants.maintenance` from *Platform jobs*, then set `TENANCY_MODE=single`, reconfigure and
restart. Deleted tenants (`status = deleted`) do not block the switch.

## What changes with the mode

| | `single` | `multi` |
|---|---|---|
| Tenant hint | ignored, always `admin` | `X-Tenant` → API key → signed token → path → subdomain (§6.3) |
| `/platform/*` | not mounted (404) | mounted, system tenant only |
| Cookies | `mj_sid` on the app origin | per tenant: path `/site/<slug>` or subdomain host (§9.1) |
| CORS | `APP_URL` + extras | plus `https://<slug>.APP_BASE_DOMAIN` when the topology uses subdomains |
| `db:migrate:tenants` | system DB only | every registered tenant |
