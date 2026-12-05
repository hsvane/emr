#!/usr/bin/env bash
# deploy/release.sh — runs on the production host (Virtualmin), uploaded by .github/workflows/cd.yml.
#
#   bash release.sh <tag>        install and release the upload incoming/<tag>.tgz
#   bash release.sh rollback     point `current` and the panel at the previous release
#
# Layout under the deploy directory (~/cleft-emr):
#   release.sh                   this script (copied on every release)
#   incoming/<tag>.tgz          uploaded release (source + dist + deploy/ecosystem.config.cjs)
#   releases/<tag>/             unpacked release, with node_modules installed here
#   env/api.env, env/db.env     generated from the production mjolnir.config; symlinked into each release
#   shared/data, shared/logs    uploaded files and logs; linked as data/ and logs/ of each release
#   current -> releases/<tag>   the running release (PM2 apps run from here)
#   previous -> releases/<tag>  the release before it, used by rollback
#
# Order follows spec §8.5: install, migrate the system database, migrate the tenant databases,
# switch and reload the API and worker, then point the panel at the new build. Rollback is
# code-only and never touches the schema (spec §8.5).
#
# Requires on the host (once, by the deploy user, with nvm): Node 24, pnpm (corepack), pm2.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PANEL_LINK="${PANEL_LINK:-$HOME/public_html}"   # Virtualmin docroot of the panel domain
KEEP_RELEASES=5

log() { printf '[release] %s\n' "$*"; }
die() { printf '[release] ERROR: %s\n' "$*" >&2; exit 1; }

point_panel() {
  local target="$1"
  if [[ -e "$PANEL_LINK" && ! -L "$PANEL_LINK" ]]; then
    die "$PANEL_LINK is a real directory; move it aside once (see docs/runbooks/deploy-production.md)"
  fi
  ln -sfn "$target/apps/adminpanel/dist" "$PANEL_LINK"
}

reload_processes() {
  local app
  # PM2 keeps the script path a process was first registered with and a reload does not change
  # it. Processes registered under another path (a release directory, as before the ecosystem
  # file used the `current` link) are deleted and started again, once.
  for app in emr-api emr-worker; do
    if pm2 describe "$app" >/dev/null 2>&1 &&
      ! pm2 describe "$app" | grep -q "exec cwd .*$ROOT/current/apps/api"; then
      log "re-registering $app with PM2 under $ROOT/current"
      pm2 delete "$app" >/dev/null
    fi
  done
  # --update-env is not used: the .env files are read by the app itself, not from the environment.
  pm2 startOrReload "$ROOT/current/deploy/ecosystem.config.cjs"
  pm2 save >/dev/null
  for app in emr-api emr-worker; do
    pm2 describe "$app" | grep -q "exec cwd .*$ROOT/current/apps/api" ||
      die "$app is not running from $ROOT/current; check: pm2 describe $app"
  done
}

# wait_healthy live|ready — /health/live once the process answers, /health/ready once every
# tenant is migrated and reachable.
wait_healthy() {
  local probe="$1" i
  for i in $(seq 1 30); do
    if curl -fsS --max-time 3 "http://127.0.0.1:3000/health/$probe" >/dev/null 2>&1; then
      log "api is $probe"
      return 0
    fi
    sleep 2
  done
  die "api not $probe on 127.0.0.1:3000 within 60 s; check: pm2 logs emr-api"
}

if [[ "${1:-}" == "rollback" ]]; then
  [[ -L previous ]] || die "no previous release recorded"
  prev="$(readlink -f previous)"
  cur="$(readlink -f current)"
  log "rolling back from $(basename "$cur") to $(basename "$prev")"
  ln -sfn "$prev" current.new && mv -T current.new current
  ln -sfn "$cur" previous.new && mv -T previous.new previous
  point_panel "$ROOT/current"
  reload_processes
  wait_healthy ready
  log "rolled back; schema was not changed"
  exit 0
fi

TAG="${1:?usage: release.sh <tag> | rollback}"
[[ "$TAG" =~ ^[A-Za-z0-9]{7,64}$ ]] || die "invalid tag: $TAG"
UPLOAD="incoming/$TAG.tgz"
REL="$ROOT/releases/$TAG"
[[ -f "$UPLOAD" ]] || die "missing $UPLOAD"
[[ -f env/api.env && -f env/db.env ]] || die "missing env/api.env or env/db.env"
chmod 600 env/api.env env/db.env

log "unpack $TAG"
rm -rf "$REL" && mkdir -p "$REL"
tar -xzf "$UPLOAD" -C "$REL"
rm -f "$UPLOAD"
ln -sfn "$ROOT/env/api.env" "$REL/apps/api/.env"
ln -sfn "$ROOT/env/db.env" "$REL/packages/db/.env"
# LOG_DIR (./logs) and the local storage root (./data/storage, platform setting) resolve against
# the release root. Link both to shared directories so uploaded files (photos, consents) and logs
# survive releases and the pruning of old ones.
mkdir -p "$ROOT/shared/data" "$ROOT/shared/logs"
chmod 700 "$ROOT/shared/data"
rm -rf "$REL/data" "$REL/logs"
ln -sfn "$ROOT/shared/data" "$REL/data"
ln -sfn "$ROOT/shared/logs" "$REL/logs"

log "install workspace dependencies (hoisted, as in apps/api/Dockerfile: workspace packages are inlined into dist/)"
cd "$REL"
# tsup inlines packages/db into apps/api/dist, so its third-party imports (mysql2, pg) must resolve
# from the root node_modules. Set the hoist in this release's copy of the workspace file, not only
# as a CLI flag: pnpm verifies and reinstalls before every `pnpm run` (the migrations below), and
# that reinstall ignores the flag. It undid the hoist on the first production release.
printf '\n# Added by deploy/release.sh on the host only.\nshamefullyHoist: true\n' >> pnpm-workspace.yaml
pnpm install --frozen-lockfile --shamefully-hoist
for pkg in mysql2 pg; do
  [[ -e "node_modules/$pkg" ]] || die "node_modules/$pkg missing after install: dependencies were not hoisted"
done

log "migrate system database (spec §8.5 step 2)"
(cd packages/db && pnpm run migrate:system)

cd "$ROOT"
if [[ -L current ]]; then
  ln -sfn "$(readlink -f current)" previous.new && mv -T previous.new previous
fi
ln -sfn "$REL" current.new && mv -T current.new current

log "reload api and worker with PM2 (step 3)"
reload_processes
wait_healthy live

log "migrate tenant databases (step 4; tenants stay gated until migrated)"
(cd "$REL/packages/db" && pnpm run migrate:tenants --concurrency 8)
wait_healthy ready

log "point the panel at this release (step 5)"
point_panel "$ROOT/current"

# Keep the newest releases only; the current and previous ones are always kept.
ls -1dt releases/*/ 2>/dev/null | tail -n +"$((KEEP_RELEASES + 1))" | xargs -r rm -rf
log "released $TAG"
