# apps/api/Dockerfile — api and worker share this image; only the command differs (spec §8.5).
# Build from the repository root:
#   docker build -f apps/api/Dockerfile -t mjolnir-api .
# Run the worker instead of the api by overriding the command:
#   docker run mjolnir-api node apps/api/dist/worker.js
# The `migrator` target is the init container of the deployment order (spec §8.5, docs/runbooks/
# first-deploy.md): `docker build --target migrator -t mjolnir-migrator .`, then
#   docker run mjolnir-migrator                                                   # migrate:system
#   docker run mjolnir-migrator pnpm --filter @mjolnir/db migrate:tenants --concurrency 8
#
# Multi-stage, turbo-pruned build (https://turborepo.dev/docs/guides/tools/docker): the final
# image carries only @mjolnir/api's own dependency closure, not the whole monorepo's dev
# dependencies. tsup inlines every `@mjolnir/*` workspace package into dist/ (see
# apps/api/tsup.config.ts's `noExternal`), so only third-party (node_modules) packages need to
# survive into the runtime stage.

ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
RUN corepack enable

# --- prune: compute the minimal workspace subset for @mjolnir/api ---------------------------
FROM base AS pruner
WORKDIR /app
COPY . .
RUN pnpm dlx turbo@2.11.2 prune @mjolnir/api --docker

# --- install + build --------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app
COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=pruner /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ .
# Not part of any package, so `turbo prune` doesn't carry it: openapi:emit (a `build` dependency,
# turbo.json) falls back to it for config defaults when no mjolnir.config exists (packages/config/
# src/load.ts) — exactly the case here, since real config is never baked into the image (rule 1).
COPY mjolnir.config.example ./mjolnir.config.example
RUN pnpm turbo run build --filter=@mjolnir/api

# --- migrator: the init container of spec §8.5's deployment order --------------------------
# Forked before the prod-only reinstall below, so it keeps the full dev toolchain @mjolnir/db's
# CLI needs (tsx, drizzle-kit) — this is a short-lived one-off container, not a long-running
# service, so the extra weight of devDependencies doesn't carry the same cost it would for the
# runtime image. Needs packages/db/.env mounted the same way apps/api/Dockerfile's runtime stage
# needs apps/api/.env (see docs/runbooks/first-deploy.md's Production section).
FROM builder AS migrator
WORKDIR /app
# mjolnir.config.example was only ever needed for openapi:emit above; drop it here so the image
# doesn't carry dev-tooling cruft into what's meant to be a short-lived init container.
RUN rm -f mjolnir.config.example && \
    addgroup -S mjolnir && adduser -S mjolnir -G mjolnir && chown -R mjolnir:mjolnir /app
USER mjolnir
CMD ["pnpm", "--filter", "@mjolnir/db", "migrate:system"]

# --- runtime-prep: a second fork off `builder`, not `migrator` -------------------------------
# Must be its own stage, not more instructions tacked onto `builder`: once `FROM builder AS
# migrator` above ran, subsequent instructions with no new FROM would apply to `migrator`, not
# `builder` — silently stripping the dev toolchain `migrator` exists to keep.
FROM builder AS runtime-prep
WORKDIR /app
# Re-install production-only, hoisted. Two reasons this isn't the default isolated layout:
# (1) drops devDependencies (tsup, vitest, eslint, …) now that dist/ exists, so the runtime stage
# never sees them; (2) tsup inlines every @mjolnir/* package's *source* into one bundle per entry
# point (apps/api/tsup.config.ts's `noExternal`), so at runtime `apps/api/dist/main.js` resolves
# bare imports like `pg`/`mysql2` from *its own* ancestor directories — but pnpm's isolated
# layout puts those in packages/db/node_modules (where the *source* lives), which is not an
# ancestor of apps/api/dist/ and is invisible to Node's resolver from there. Hoisting everything
# into one node_modules at the workspace root sidesteps the mismatch (found by running the built
# image, not just building it: `Cannot find package 'mysql2' imported from apps/api/dist/main.js`).
RUN rm -rf node_modules apps/api/node_modules && \
    pnpm install --frozen-lockfile --prod --filter=@mjolnir/api... --shamefully-hoist

# --- runtime: non-root, minimal, read-only-root-filesystem-friendly -------------------------
FROM ${NODE_IMAGE} AS runtime
RUN apk add --no-cache dumb-init && \
    addgroup -S mjolnir && adduser -S mjolnir -G mjolnir
WORKDIR /app
ENV NODE_ENV=production
# The whole pruned tree, not a hand-picked subset: pnpm's default isolated node_modules gives
# *each* workspace package its own node_modules/ symlink directory for its own dependencies
# (packages/db's pg and mysql2 live in packages/db/node_modules, not apps/api's or the root's).
# tsup inlines every @mjolnir/* package's source into one bundle per entry point, but Node still
# resolves each bundle's bare imports (`pg`, `mysql2`, …) by walking up from *where dist/ sits*
# — cherry-picking apps/api/node_modules + root node_modules silently drops whatever a workspace
# dependency (not apps/api itself) declared, which only fails at the specific runtime code path
# that imports it (found by actually running this image, not just building it).
COPY --from=runtime-prep --chown=mjolnir:mjolnir /app ./
# Writable even under `docker run --read-only`: LOG_DIR (default ./logs) and local file storage.
# `mjolnir.config`/`.env` are never baked in (spec §8.5's init-container migration step and the
# platform's own secret manager supply them as mounted files or env vars at deploy time).
RUN mkdir -p /app/logs /app/data/storage && chown -R mjolnir:mjolnir /app/logs /app/data
VOLUME ["/app/logs", "/app/data"]
USER mjolnir
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.SERVICES_API_PORT||3000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["dumb-init", "--"]
# --frozen-intrinsics (spec §8.5) was tried and is NOT compatible with this stack: pino (this
# app's logger, used everywhere per CLAUDE.md rule 13) writes `Error.prepareStackTrace` at
# startup to capture caller info (node_modules/pino/lib/caller.js), which a frozen `Error`
# intrinsic makes read-only — `node --frozen-intrinsics apps/api/dist/main.js` crashes before
# the first log line with "Cannot assign to read only property 'prepareStackTrace'". Left off
# for that reason; re-check this the next time pino or Node's frozen-intrinsics support changes.
CMD ["node", "apps/api/dist/main.js"]
