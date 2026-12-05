#!/usr/bin/env bash
# script/local-release.sh — rehearse a production release on a local replica of the host.
#
#   ./script/local-release.sh              build the working tree like CD does, release it on the
#                                          replica with deploy/release.sh, run deploy/smoke.mjs
#   ./script/local-release.sh smoke        only run the smoke test against the replica
#   ./script/local-release.sh rollback     deploy/release.sh rollback on the replica
#   ./script/local-release.sh shell        SSH into the replica as the deploy user
#   ./script/local-release.sh down         stop the replica (data is kept)
#   ./script/local-release.sh reset        remove the replica, its data and .local-release/
#
# Needs only Docker and bash (Git Bash on Windows): Node, pnpm and the build run in a node
# container. The release goes through the same deploy/package.sh and deploy/ship.sh as
# .github/workflows/cd.yml, onto deploy/local (Debian 13, Apache + .htaccess, PM2, MariaDB).
# Run it before `git push origin production` (docs/runbooks/local-release.md).
#
# State lives in .local-release/ (git-ignored): the replica's keys and database password, the
# secrets of its mjolnir.config, the first owner's credentials and the last build. All of it is
# local-only throwaway material, never production's.
set -euo pipefail

cd "$(dirname "$0")/.."
STATE=.local-release
URL=https://emr.localhost:8443
COMPOSE=(docker compose -f deploy/local/compose.yml)
SSH_PORT=2222
export MSYS_NO_PATHCONV=1   # Git Bash: pass container paths to docker untouched

log() { printf '\033[1m[local-release]\033[0m %s\n' "$*"; }
die() { printf '[local-release] ERROR: %s\n' "$*" >&2; exit 1; }

# Absolute path Docker accepts for a bind mount (C:/… under Git Bash).
host_path() { (cd "$1" && { pwd -W 2>/dev/null || pwd; }); }

ssh_opts() {
  printf '%s' "-o BatchMode=yes -o LogLevel=ERROR -i $STATE/deploy_key -o IdentitiesOnly=yes" \
    " -o PasswordAuthentication=no -o StrictHostKeyChecking=yes" \
    " -o UserKnownHostsFile=$STATE/known_hosts"
}
on_replica() {
  # shellcheck disable=SC2046
  ssh $(ssh_opts) -p "$SSH_PORT" rotafeliz@127.0.0.1 "$@"
}

# --- state: keys, database password, configuration -----------------------------------------------

init_state() {
  command -v docker >/dev/null || die 'docker is required'
  command -v ssh-keygen >/dev/null || die 'ssh-keygen is required (Git Bash ships it)'
  command -v openssl >/dev/null || die 'openssl is required (Git Bash ships it)'
  mkdir -p "$STATE/replica" "$STATE/secrets"
  [[ -f "$STATE/deploy_key" ]] || ssh-keygen -q -t ed25519 -N '' -C emr-local-deploy -f "$STATE/deploy_key"
  cp "$STATE/deploy_key.pub" "$STATE/replica/deploy_key.pub"
  if [[ ! -f "$STATE/replica/ssh_host_ed25519_key" ]]; then
    ssh-keygen -q -t ed25519 -N '' -C emr-replica -f "$STATE/replica/ssh_host_ed25519_key"
  fi
  # Pinned like deploy/known_hosts pins production's: no trust on first use.
  printf '[127.0.0.1]:%s %s\n' "$SSH_PORT" "$(cut -d' ' -f1,2 "$STATE/replica/ssh_host_ed25519_key.pub")" \
    > "$STATE/known_hosts"
  secret db_password hex
  cp "$STATE/secrets/db_password" "$STATE/replica/db_password"
  secret encryption_key base64
  secret state_secret base64
  secret metrics_token hex
}

# secret <name> hex|base64 — generated once, kept in .local-release/secrets.
secret() {
  local file="$STATE/secrets/$1"
  [[ -s "$file" ]] && return 0
  if [[ "$2" == hex ]]; then openssl rand -hex 24 > "$file"; else openssl rand -base64 32 > "$file"; fi
}
read_secret() { tr -d '\r\n' < "$STATE/secrets/$1"; }

# The replica's mjolnir.config: rebuilt from mjolnir.config.example on every run (so new keys are
# picked up), with the same changes the production config makes to the example, pointed at the
# replica's domain and database.
write_config() {
  local out="$STATE/mjolnir.config"
  awk -v pairs="$(config_overrides)" '
    BEGIN { n = split(pairs, lines, "\n"); for (i = 1; i <= n; i++) if (lines[i] != "") {
      k = substr(lines[i], 1, index(lines[i], "=") - 1); v[k] = lines[i]; order[++m] = k } }
    { key = $0; sub(/=.*/, "", key)
      if (key in v && $0 !~ /^[[:space:]]*#/) { print v[key]; done[key] = 1 } else print }
    END { for (i = 1; i <= m; i++) if (!(order[i] in done)) print v[order[i]] }
  ' mjolnir.config.example > "$out"
}
config_overrides() {
  cat <<EOF
APP_ENV=production
APP_URL=$URL
APP_API_URL=$URL/api
APP_BASE_DOMAIN=emr.localhost
APP_OWNER_EMAIL=owner@emr.localhost
DB_DRIVER=mariadb
DB_URL=mysql://emr:$(read_secret db_password)@127.0.0.1:3306/emr
LOG_PRETTY=false
LOG_METRICS_TOKEN=$(read_secret metrics_token)
SECURITY_ENCRYPTION_KEYS=k1:$(read_secret encryption_key)
SECURITY_ENCRYPTION_ACTIVE_KID=k1
SECURITY_STATE_SECRET=$(read_secret state_secret)
SECURITY_TRUST_PROXY=127.0.0.1
SERVICES_DB_MANAGED=false
SERVICES_DB_PORT=3306
SERVICES_MAILPIT_ENABLED=false
EOF
}

# --- replica --------------------------------------------------------------------------------------

replica_up() {
  log 'start the replica (deploy/local)'
  "${COMPOSE[@]}" up -d --build --quiet-pull
  local i
  for i in $(seq 1 60); do
    on_replica true 2>/dev/null && return 0
    sleep 2
  done
  "${COMPOSE[@]}" logs --tail 50 server
  die 'the replica did not accept SSH within 2 minutes'
}

# --- build (in a node container, like the CD runner) ----------------------------------------------

build() {
  local tag="$1" out
  rm -rf "$STATE/out" && mkdir -p "$STATE/out"
  out="$(host_path "$STATE/out")"
  log "build and package $tag from the working tree (deploy/package.sh)"
  # The working tree as git sees it (tracked and untracked, never ignored files) plus .git, which
  # package.sh uses for the file list. Uncommitted changes are included: that is the point.
  { git ls-files -z --cached --others --exclude-standard; printf '.git\0'; } |
    tar --null --ignore-failed-read -T - -cf - 2>/dev/null |
    docker run --rm -i \
      -e CI=1 -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
      -v emr-local-pnpm-store:/pnpm-store \
      -v "$out:/out" \
      -v "$(host_path "$STATE")/mjolnir.config:/cfg/mjolnir.config:ro" \
      "node:$(tr -d '\r\n' < .nvmrc)" bash -c "
        set -euo pipefail
        mkdir /w && cd /w && tar -xf -
        git config --global --add safe.directory /w
        cp /cfg/mjolnir.config mjolnir.config
        corepack enable
        pnpm config set store-dir /pnpm-store >/dev/null
        pnpm install --frozen-lockfile --reporter=append-only | tail -n 3
        bash deploy/package.sh /out '$tag'
      "
}

# --- release, first owner, smoke --------------------------------------------------------------------

ship() {
  local tag="$1"
  log "release $tag on the replica (deploy/ship.sh → deploy/release.sh)"
  DEPLOY_HOST=127.0.0.1 DEPLOY_USER=rotafeliz DEPLOY_PORT="$SSH_PORT" DEPLOY_PATH=cleft-emr \
    SSH_OPTS="$(ssh_opts)" bash deploy/ship.sh "$STATE/out" "$tag"
}

# The seed prints the first owner's password once (runbook "First release only"). On the replica
# it is kept in ~/cleft-emr/owner.txt for the smoke test and copied to .local-release/owner.txt.
first_owner() {
  if ! on_replica 'test -s cleft-emr/owner.txt'; then
    log 'first release: seed the database and keep the first owner credentials'
    on_replica 'set -o pipefail; d=$HOME/cleft-emr; cd "$d/current/packages/db" && pnpm run seed > "$d/seed.log" 2>&1
      st=$?; grep -E "^[[:space:]]*(email|password):" "$d/seed.log" > "$d/owner.txt"
      chmod 600 "$d/owner.txt" "$d/seed.log"; exit $st' ||
      die 'seed failed: ./script/local-release.sh shell, then cat cleft-emr/seed.log'
    on_replica 'test -s cleft-emr/owner.txt' ||
      die 'the database already had users, so the seed printed no password; run reset to start over'
  fi
  on_replica 'cat cleft-emr/owner.txt' > "$STATE/owner.txt"
}

smoke() {
  log "smoke test through Apache ($URL)"
  # The replica trusts its own certificate; nothing turns TLS verification off.
  on_replica "cd cleft-emr/current && NODE_EXTRA_CA_CERTS=/etc/ssl/emr-local/cert.pem \
    SMOKE_CREDENTIALS=\$HOME/cleft-emr/owner.txt SMOKE_MAILPIT_URL=http://127.0.0.1:8025 \
    node deploy/smoke.mjs $URL"
}

summary() {
  cat <<EOF

  Panel     $URL   (local certificate: accept it once in the browser)
  Login     $(grep -i email "$STATE/owner.txt" | awk '{print $2}')  — password in $STATE/owner.txt
  Emails    http://localhost:8026
  Shell     ./script/local-release.sh shell
EOF
}

case "${1:-release}" in
  release)
    init_state
    write_config
    tag="L$(git rev-parse --short=7 HEAD)$(date +%m%d%H%M%S)"
    [[ -z "$(git status --porcelain)" ]] || log 'the working tree has uncommitted changes: they are included'
    replica_up
    build "$tag"
    ship "$tag"
    first_owner
    smoke
    summary
    ;;
  smoke) init_state; replica_up; smoke ;;
  # The copy of release.sh the last release uploaded, as on the host (runbook "Rollback").
  rollback) init_state; replica_up; on_replica 'cd cleft-emr && bash incoming/release.sh rollback' ;;
  shell)
    init_state
    # shellcheck disable=SC2046
    exec ssh $(ssh_opts | sed 's/-o BatchMode=yes//') -t -p "$SSH_PORT" rotafeliz@127.0.0.1
    ;;
  down) "${COMPOSE[@]}" stop ;;
  reset)
    "${COMPOSE[@]}" down -v --remove-orphans
    rm -rf "$STATE"
    log 'replica and .local-release/ removed'
    ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac
