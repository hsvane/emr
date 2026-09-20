# Switch the resolution topology (path ↔ subdomain ↔ both)

How tenants are resolved from the request in multi-tenant mode (spec §6.3, §5.3).

## Topologies

| `TENANCY_RESOLUTION` | Panel URL | API URL | Tenant resolved from |
|---|---|---|---|
| `path` | `https://SITE.com/<slug>/…` | `https://SITE.com/api/…` | first path segment, sent as the `X-Tenant` hint |
| `subdomain` | `https://<slug>.SITE.com/…` | `https://api.SITE.com/…` | `Host` header (`<slug>.APP_BASE_DOMAIN`) |
| `both` | either of the above | either of the above | host first, then path |

The system tenant is `admin` (`TENANCY_ADMIN_SUBDOMAIN`), so the platform panel lives at
`https://SITE.com/admin` or `https://admin.SITE.com`.

The slug taken from the URL is only a **hint**: the session or API key decides the tenant and
the hint is validated against it (`tenant_mismatch` when they disagree). Changing the topology
therefore never changes who can access what; it only changes the URLs.

## Procedure

1. **Prepare the edge.** `infra/caddy/Caddyfile.path` and `infra/caddy/Caddyfile.subdomain`
   are working examples; `subdomain` and `both` need a wildcard certificate for
   `*.SITE.com` (DNS challenge) and a wildcard DNS record. See `infra/caddy/README.md`.
2. **Edit `mjolnir.config`**:

   ```
   APP_URL=https://admin.SITE.com        # panel URL of the system tenant
   APP_API_URL=https://api.SITE.com      # public API URL
   APP_BASE_DOMAIN=SITE.com              # tenants become <slug>.SITE.com
   TENANCY_RESOLUTION=subdomain          # or both, or path
   ```

   For `path`, `APP_URL=https://SITE.com/admin` and `APP_API_URL=https://SITE.com/api`
   (or the same host with `TENANCY_PATH_PREFIX` when the panel hangs under a prefix).
3. Run `./script/reconfigure.sh` (non-interactive: `MJOLNIR_ASSUME_DEFAULTS=1`). It regenerates every `.env`,
   the panel build constants, the CORS allow-list (`https://<slug>.SITE.com` is allowed
   automatically when the resolution is not `path`) and the cookie attributes.
4. Restart the API, the worker and the panel (`./script/service.sh restart`).
5. Check `GET /public/config` returns the new `tenancy.resolution` and open the panel of
   one tenant and of the system tenant.

## Effects

- **Users sign in again.** The session cookie's `Domain`/`Path` scope depends on the topology
  (spec §9.1); existing cookies are simply not sent to the new origin.
- **Email links** are built from `APP_URL`/`APP_BASE_DOMAIN` at send time, so invitations and
  password resets sent before the switch keep the old URLs. Ask users to request a new one if
  the old origin is gone; the tokens themselves stay valid.
- **API keys** are unaffected: the key decides the tenant, the hint is only checked.
- **Webhooks** registered with third parties (spec §13) carry the old public URL; re-register them
  when `APP_API_URL` changes.

## Local development

Every browser resolves `*.localhost` to the loopback address, so `subdomain` and `both` work
without DNS: set `APP_BASE_DOMAIN=localhost`, `APP_URL=http://admin.localhost:5173` and
`APP_API_URL=http://api.localhost:3000`. The Vite dev server proxies `/api` to the API on the
same host and the API answers on every `*.localhost` host; `pnpm dev` needs no extra setup
(spec §19.2).
