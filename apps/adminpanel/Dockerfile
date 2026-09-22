# apps/adminpanel/Dockerfile — builds the static SPA and serves it with Caddy (spec §8.5, §4.4).
# Build from the repository root:
#   docker build -f apps/adminpanel/Dockerfile -t mjolnir-panel .
#
# Vite bakes VITE_* variables into the built JS at build time, unlike the api/worker image's
# runtime-mounted .env (apps/api/Dockerfile) — there is no way to change them after this image is
# built. Generate apps/adminpanel/.env for the target environment (mjolnir.config →
# ./script/reconfigure.sh, or `pnpm config:generate` against a production mjolnir.config) and
# make sure it's present in the build context before running `docker build`.
#
# Not turbo-pruned like apps/api/Dockerfile: the panel's build depends on @mjolnir/api-client's
# generated types, which depend on @mjolnir/api's own openapi:emit — a turbo *task* dependency
# (turbo.json), not a package.json dependency, so `turbo prune @mjolnir/adminpanel` would drop
# apps/api entirely and break the build. A full monorepo install is a build-time-only cost here:
# nothing from node_modules ships in the final image, only the static dist/ output.

ARG NODE_IMAGE=node:24-alpine
ARG CADDY_IMAGE=caddy:2-alpine

FROM ${NODE_IMAGE} AS builder
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@mjolnir/adminpanel

# --- runtime: Caddy, non-root, read-only-root-filesystem-friendly ---------------------------
FROM ${CADDY_IMAGE} AS runtime
# The official image runs as root with no unprivileged user of its own; add one (spec §8.5).
RUN addgroup -S caddy && adduser -S caddy -G caddy
COPY --chown=caddy:caddy infra/caddy/Caddyfile.panel-image /etc/caddy/Caddyfile
COPY --from=builder --chown=caddy:caddy /app/apps/adminpanel/dist /srv/mjolnir/panel
# Caddy needs a writable directory for its runtime config/data even when otherwise read-only.
RUN mkdir -p /config/caddy /data/caddy && chown -R caddy:caddy /config/caddy /data/caddy
VOLUME ["/config/caddy", "/data/caddy"]
USER caddy
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=6 \
  CMD ["wget", "-qO-", "http://127.0.0.1:8080/"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
