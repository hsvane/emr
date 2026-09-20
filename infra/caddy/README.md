# Reverse proxy examples (Caddy)

Two Caddyfiles, one per topology of spec §4.4. Both assume the panel was built with
`pnpm --filter @mjolnir/adminpanel build` into `apps/adminpanel/dist` and copied to
`/srv/mjolnir/panel`, and that the API listens on `127.0.0.1:3000`
(`SERVICES_API_HOST`/`SERVICES_API_PORT`). Replace `SITE.com`.

| File | `TENANCY_RESOLUTION` | URLs |
|---|---|---|
| `Caddyfile.path` | `path` (default) or `single` mode | `https://app.SITE.com/admin`, `/site/<slug>`, `/api/*` |
| `Caddyfile.subdomain` | `subdomain` | `https://admin.SITE.com`, `https://<slug>.SITE.com`, `https://api.SITE.com` |

The path topology needs one certificate and no CORS. The subdomain topology needs a wildcard
DNS record and a wildcard certificate, which Caddy can only obtain through a DNS challenge
(`tls { dns <provider> … }` with the matching Caddy DNS module); the API allows the
`https://*.SITE.com` origins computed from `APP_BASE_DOMAIN`.

`mjolnir.config` for each:

```
# path
APP_URL=https://app.SITE.com
APP_API_URL=https://app.SITE.com/api
TENANCY_RESOLUTION=path
SECURITY_TRUST_PROXY=127.0.0.1

# subdomain
APP_URL=https://admin.SITE.com
APP_API_URL=https://api.SITE.com
APP_BASE_DOMAIN=SITE.com
TENANCY_RESOLUTION=subdomain
SECURITY_TRUST_PROXY=127.0.0.1
```

Caddy sets `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host` by default; the API
trusts them only when `SECURITY_TRUST_PROXY` is set.
