#!/usr/bin/env bash
# script/reconfigure.sh — interactive setup of a Mjolnir checkout (spec §5.7). No parameters.
#
# Asks for every value, generates the secrets that are empty, writes `mjolnir.config`, creates
# the runtime directories, installs dependencies, writes every generated file (§5.5), starts
# the database, migrates, seeds and imports legacy settings. Idempotent: running it twice
# without changes rewrites the same files and never deletes data.
#
# Settings first (CLAUDE.md rule 1, spec §5.3): only what must be known before the database is
# reachable is asked here. SMTP, storage, Meta, translation and AI providers, the app name and
# the session/login policies are platform settings edited in the panel. Values of those keys
# still found in an old mjolnir.config (and the defaults implied by the managed dev services:
# Mailpit, MinIO, LibreTranslate) are imported into the settings once, never over a value set
# in the panel, and are no longer written to mjolnir.config.
#
# Changing the set of mjolnir.config keys (add, remove, rename, move to a setting) means
# updating this script in the same change: prompts, defaults, generated secrets, MOVED_KEYS.
#
# Non-interactive use (CI, tests): when stdin is not a terminal, or MJOLNIR_ASSUME_DEFAULTS=1 is
# set, every prompt takes its current value (from mjolnir.config) or the example default.
set -euo pipefail

# shellcheck source=script/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$MJ_ROOT"
trap 'rm -f "$MJ_CONFIG.tmp"' EXIT

declare -A DEF=() OLD=() CUR=() LEGACY=()
HAD_CONFIG=0
SEED_OUTPUT=''
DOCKER_COMPOSE=''
# Written by write_config, read and deleted by import_legacy_settings (holds secrets: 0600).
LEGACY_FILE='.run/legacy-settings.config'

# Keys that moved from mjolnir.config to platform settings (spec §5.3). A test keeps this list
# equal to RUNTIME_KEYS in packages/config.
MOVED_KEYS=(
  APP_NAME SECURITY_SESSION_IDLE_MINUTES SECURITY_SESSION_ABSOLUTE_HOURS SECURITY_LOGIN_MAX_ATTEMPTS
  SECURITY_LOGIN_LOCK_MINUTES TENANCY_IMPERSONATION_ENABLED TENANCY_IMPERSONATION_MAX_MINUTES TENANCY_RESERVED_SLUGS
  STORAGE_DRIVER STORAGE_LOCAL_ROOT STORAGE_S3_ENDPOINT STORAGE_S3_REGION
  STORAGE_S3_BUCKET STORAGE_S3_ACCESS_KEY STORAGE_S3_SECRET_KEY STORAGE_S3_FORCE_PATH_STYLE
  STORAGE_MAX_UPLOAD_MB STORAGE_SIGNED_URL_TTL_SECONDS SMTP_HOST SMTP_PORT
  SMTP_SECURE SMTP_USER SMTP_PASSWORD SMTP_FROM_EMAIL
  SMTP_FROM_NAME SMTP_TENANT_FALLBACK_TO_PLATFORM META_ENABLED META_APP_ID
  META_APP_SECRET META_LOGIN_CONFIG_ID META_WA_EMBEDDED_SIGNUP_CONFIG_ID META_WEBHOOK_VERIFY_TOKEN
  META_GRAPH_VERSION TRANSLATION_DEFAULT_PROVIDER TRANSLATION_LIBRETRANSLATE_URL TRANSLATION_LIBRETRANSLATE_API_KEY
  TRANSLATION_DEEPL_API_KEY TRANSLATION_LLM_BASE_URL TRANSLATION_LLM_API_KEY TRANSLATION_LLM_MODEL
  AI_ENABLED AI_DRIVER AI_BASE_URL AI_API_KEY
  AI_SPEECH_BASE_URL AI_SPEECH_API_KEY AI_CHAT_MODEL AI_VISION_MODEL
  AI_STT_MODEL AI_TTS_MODEL AI_TIMEOUT_MS LOG_CLIENT_ERRORS_ENABLED
)
is_moved_key() {
  local key
  for key in "${MOVED_KEYS[@]}"; do [[ "$key" == "$1" ]] && return 0; done
  return 1
}

# legacy_default <KEY> <value> — a value the settings import uses unless the old file had one.
legacy_default() { [[ -n "${LEGACY[$1]-}" ]] || LEGACY[$1]="$2"; }

# ---------------------------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------------------------

# ask <KEY> <label> [validator [arg]] [--secret] — prompts for one key of CUR.
ask() {
  local key="$1" label="$2" value
  shift 2
  prompt value "$label" "${CUR[$key]}" "$@"
  CUR[$key]="$value"
}

# set_default <KEY> <value> — pre-fills CUR[KEY] only when it is empty.
set_default() { [[ -n "${CUR[$1]}" ]] || CUR[$1]="$2"; }

is_dsn_or_empty()   { [[ -z "$1" ]] || is_dsn "$1" "$2"; }
is_url_or_empty()   { [[ -z "$1" ]] || is_url "$1"; }
is_redis_or_empty() { [[ -z "$1" ]] || is_redis_url "$1"; }
is_email()          { [[ "$1" =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]]; }
is_graph_version()  { [[ "$1" =~ ^v[0-9]+\.[0-9]+$ ]]; }
is_trust_proxy()    { is_bool "$1" || [[ "$1" =~ ^[0-9a-fA-F.:/]+(,[[:space:]]*[0-9a-fA-F.:/]+)*$ ]]; }
is_locale_list()    {
  local item
  local -a items
  IFS=',' read -r -a items <<<"$1"
  (( ${#items[@]} > 0 )) || return 1
  for item in "${items[@]}"; do is_locale "${item// /}" || return 1; done
}
is_data_dir() { [[ -n "$1" && "$1" != *[[:space:]]* ]]; }

managed_services_enabled() {
  [[ "${CUR[SERVICES_DB_MANAGED]}" == true || "${CUR[SERVICES_MAILPIT_ENABLED]}" == true ||
     "${CUR[SERVICES_MINIO_ENABLED]}" == true || "${CUR[SERVICES_REDIS_ENABLED]}" == true ||
     "${CUR[SERVICES_LIBRETRANSLATE_ENABLED]}" == true || "${CUR[SERVICES_OBSERVABILITY_ENABLED]}" == true ]]
}

# ---------------------------------------------------------------------------------------------
# 1. Preflight
# ---------------------------------------------------------------------------------------------

preflight() {
  step 1/13 'Preflight'
  local missing=0
  if ! has_cmd node || (( $(node_major) < 24 )); then
    err "node >= 24 is required (found: $(node --version 2>/dev/null || echo none)). Install it from https://nodejs.org or with nvm/fnm; the version is pinned in .nvmrc."
    missing=1
  else
    ok "node $(node --version)"
  fi
  if ! has_cmd pnpm; then
    err "pnpm is required. Enable it with 'corepack enable' (Node ships corepack) or see https://pnpm.io/installation."
    missing=1
  else
    ok "pnpm $(pnpm --version)"
  fi
  if ! has_cmd git; then
    err "git is required. Install it from https://git-scm.com (on Windows it also provides Git Bash)."
    missing=1
  else
    ok "git $(git --version | sed 's/^git version //')"
  fi
  if ! has_cmd openssl; then
    err "openssl is required to generate secrets (Git Bash ships it; on Linux install the openssl package)."
    missing=1
  fi
  if ! has_cmd curl; then
    warn "curl not found: service.sh cannot run health checks. Install curl."
  fi
  if DOCKER_COMPOSE="$(docker_compose)"; then
    ok "$DOCKER_COMPOSE ($($DOCKER_COMPOSE version --short 2>/dev/null || echo '?'))"
  elif managed_services_enabled; then
    warn "docker compose not found but managed services are enabled (SERVICES_DB_MANAGED, SERVICES_MAILPIT_ENABLED, ...)."
    warn "Install Docker Desktop (https://docs.docker.com/get-docker/) or answer 'false' to the managed services below."
  fi
  (( missing == 0 )) || die 1 'preflight failed; install the missing tools and run ./script/reconfigure.sh again'
}

# ---------------------------------------------------------------------------------------------
# 2. Load current values
# ---------------------------------------------------------------------------------------------

# Silent; runs before the preflight so it knows which managed services are enabled.
load_values() {
  config_load "$MJ_EXAMPLE" DEF
  local key
  if [[ -f "$MJ_CONFIG" ]]; then
    HAD_CONFIG=1
    config_load "$MJ_CONFIG" OLD
  fi
  for key in "${!DEF[@]}"; do
    CUR[$key]="${OLD[$key]-${DEF[$key]}}"
  done
  for key in "${!OLD[@]}"; do
    if is_moved_key "$key" && [[ -n "${OLD[$key]}" ]]; then LEGACY[$key]="${OLD[$key]}"; fi
  done
}

report_values() {
  step 2/13 'Load current values'
  if (( HAD_CONFIG )); then
    ok "defaults come from mjolnir.config ($(hash_config | cut -c1-12))"
  else
    ok 'no mjolnir.config yet: defaults come from mjolnir.config.example'
  fi
  if ! prompt_interactive; then
    log '  stdin is not a terminal: every prompt takes its current value or default'
  fi
}

# ---------------------------------------------------------------------------------------------
# 3. Interactive prompts, grouped (spec §5.7 step 3)
# ---------------------------------------------------------------------------------------------

prompt_application() {
  heading 'Application'
  ask APP_ENV 'Environment (development | test | production)' is_enum 'development|test|production'
  ask APP_URL 'Public URL of the panel' is_url
  ask APP_API_URL 'Public URL of the API as seen by browsers' is_url
  ask APP_DEFAULT_LOCALE 'Default locale' is_locale
  ask APP_SUPPORTED_LOCALES 'Supported locales (comma-separated)' is_locale_list
}

prompt_tenancy() {
  heading 'Tenancy'
  ask TENANCY_MODE 'Tenancy mode (single | multi)' is_enum 'single|multi'
  if [[ "${CUR[TENANCY_MODE]}" == multi ]]; then
    ask TENANCY_RESOLUTION 'Tenant resolution (subdomain | path | both)' is_enum 'subdomain|path|both'
    if [[ "${CUR[TENANCY_RESOLUTION]}" != path ]]; then
      ask APP_BASE_DOMAIN 'Base domain for tenant subdomains' is_hostname
    fi
    if [[ "${CUR[TENANCY_RESOLUTION]}" != subdomain ]]; then
      ask TENANCY_PATH_PREFIX 'Path prefix for path resolution' is_path_prefix
    fi
  fi
}

prompt_database() {
  heading 'Database'
  ask DB_DRIVER 'Database driver (postgres | mariadb)' is_enum 'postgres|mariadb'
  local driver="${CUR[DB_DRIVER]}" scheme='postgres' default_port=5432 other_port=3306
  if [[ "$driver" == mariadb ]]; then scheme='mysql' default_port=3306 other_port=5432; fi
  ask SERVICES_DB_MANAGED 'Run the database with docker compose (true) or use an external server (false)' is_bool
  if [[ "${CUR[SERVICES_DB_MANAGED]}" == true ]]; then
    local user='mjolnir' password='mjolnir' database='mjolnir' parts=()
    if is_dsn "${CUR[DB_URL]}" "$driver"; then
      mapfile -t parts < <(dsn_parts "${CUR[DB_URL]}")
      user="${parts[0]:-$user}" password="${parts[1]:-$password}" database="${parts[4]:-$database}"
    fi
    [[ "${CUR[SERVICES_DB_PORT]}" == "$other_port" ]] && CUR[SERVICES_DB_PORT]="$default_port"
    ask SERVICES_DB_PORT 'Database port published on 127.0.0.1' is_port
    prompt user 'Database user' "$user" is_nonempty
    prompt password 'Database password' "$password" is_nonempty --secret
    prompt database 'Database name' "$database" is_nonempty
    CUR[DB_URL]="$scheme://$(url_encode "$user"):$(url_encode "$password")@127.0.0.1:${CUR[SERVICES_DB_PORT]}/$(url_encode "$database")"
    log "  DB_URL: $scheme://$(url_encode "$user"):********@127.0.0.1:${CUR[SERVICES_DB_PORT]}/$(url_encode "$database")"
  else
    ask DB_URL "Database URL ($scheme://user:password@host:port/database)" is_dsn "$driver"
  fi
  ask DB_READONLY_URL 'Read-only replica URL (empty = none)' is_dsn_or_empty "$driver"
  if [[ "${CUR[TENANCY_MODE]}" == multi ]]; then
    ask DB_ADMIN_URL 'Admin URL used to create tenant databases (empty = DB_URL)' is_dsn_or_empty "$driver"
  fi
}

prompt_redis() {
  heading 'Redis'
  ask SERVICES_REDIS_ENABLED 'Run Redis with docker compose' is_bool
  if [[ "${CUR[SERVICES_REDIS_ENABLED]}" == true ]]; then
    ask SERVICES_REDIS_PORT 'Redis port published on 127.0.0.1' is_port
    set_default REDIS_URL "redis://127.0.0.1:${CUR[SERVICES_REDIS_PORT]}"
  fi
  ask REDIS_URL 'Redis URL (empty = SQL-backed stores)' is_redis_or_empty
  if [[ -n "${CUR[REDIS_URL]}" ]]; then
    ask REDIS_REQUIRED 'Refuse to boot when Redis is unreachable' is_bool
  else
    CUR[REDIS_REQUIRED]=false
  fi
}

prompt_storage() {
  heading 'Storage (driver and credentials are platform settings)'
  ask SERVICES_MINIO_ENABLED 'Run MinIO (S3-compatible) with docker compose' is_bool
  if [[ "${CUR[SERVICES_MINIO_ENABLED]}" == true ]]; then
    ask SERVICES_MINIO_PORT 'MinIO API port' is_port
    ask SERVICES_MINIO_CONSOLE_PORT 'MinIO console port' is_port
    # Imported into the storage settings unless the panel already has values (spec §5.3).
    legacy_default STORAGE_DRIVER s3
    legacy_default STORAGE_S3_ENDPOINT "http://127.0.0.1:${CUR[SERVICES_MINIO_PORT]}"
    legacy_default STORAGE_S3_BUCKET 'mjolnir'
    legacy_default STORAGE_S3_ACCESS_KEY 'minioadmin'
    legacy_default STORAGE_S3_SECRET_KEY 'minioadmin'
    legacy_default STORAGE_S3_FORCE_PATH_STYLE true
  fi
}

prompt_smtp() {
  heading 'Mail (the platform SMTP is a platform setting)'
  ask SERVICES_MAILPIT_ENABLED 'Run Mailpit (development mail catcher) with docker compose' is_bool
  if [[ "${CUR[SERVICES_MAILPIT_ENABLED]}" == true ]]; then
    ask SERVICES_MAILPIT_SMTP_PORT 'Mailpit SMTP port' is_port
    ask SERVICES_MAILPIT_UI_PORT 'Mailpit web UI port' is_port
    # The platform SMTP defaults to 127.0.0.1:1025; follow a different Mailpit port.
    legacy_default SMTP_HOST 127.0.0.1
    legacy_default SMTP_PORT "${CUR[SERVICES_MAILPIT_SMTP_PORT]}"
  fi
}

prompt_translation() {
  heading 'Translation (providers are platform settings)'
  ask SERVICES_LIBRETRANSLATE_ENABLED 'Run LibreTranslate with docker compose' is_bool
  if [[ "${CUR[SERVICES_LIBRETRANSLATE_ENABLED]}" == true ]]; then
    ask SERVICES_LIBRETRANSLATE_PORT 'LibreTranslate port' is_port
    legacy_default TRANSLATION_LIBRETRANSLATE_URL "http://127.0.0.1:${CUR[SERVICES_LIBRETRANSLATE_PORT]}"
  fi
}

prompt_ai() {
  heading 'AI (providers are platform settings)'
  # The SSRF guard stays here (spec §14.5): only these hosts may answer an AI call from a
  # private or loopback address, so a panel user cannot widen it.
  ask AI_ALLOW_HOSTS 'Self-hosted model hosts allowed on private addresses (comma-separated, optional)'
}

prompt_logging() {
  heading 'Logging'
  ask LOG_LEVEL 'Log level (trace | debug | info | warn | error | fatal)' is_enum 'trace|debug|info|warn|error|fatal'
  ask LOG_DIR 'Log directory' is_nonempty
  ask LOG_PRETTY 'Pretty-print logs on stdout' is_bool
  ask LOG_PERF_ENABLED 'Write the performance stream (performance.jsonl)' is_bool
}

prompt_security() {
  heading 'Security'
  ask SECURITY_TRUST_PROXY 'Trust proxy headers (false | true | comma-separated IPs/CIDRs)' is_trust_proxy
  ask SECURITY_CORS_EXTRA_ORIGINS 'Extra CORS origins (comma-separated, optional)'
}

prompt_services() {
  heading 'Development processes'
  ask SERVICES_DATA_DIR 'Data directory for managed services and local storage' is_data_dir
  ask SERVICES_API_HOST 'API bind host' is_nonempty
  ask SERVICES_API_PORT 'API port' is_port
  while true; do
    ask SERVICES_PANEL_PORT 'Panel dev server port' is_port
    [[ "${CUR[SERVICES_PANEL_PORT]}" != "${CUR[SERVICES_API_PORT]}" ]] && break
    err 'the panel port must differ from the API port'
    prompt_interactive || exit 1
  done
  ask SERVICES_WORKER_ENABLED 'Start the worker process' is_bool
  ask SERVICES_OBSERVABILITY_ENABLED 'Run the observability stack (Grafana) with docker compose' is_bool
  if [[ "${CUR[SERVICES_OBSERVABILITY_ENABLED]}" == true ]]; then
    ask SERVICES_GRAFANA_PORT 'Grafana port' is_port
    ask SERVICES_PROMETHEUS_PORT 'Prometheus port' is_port
  fi
}

# Secrets that are empty are generated (spec §5.7 step 3). An active kid missing from the key
# list gets a fresh key appended, which is how rotation starts.
generate_secrets() {
  heading 'Secrets'
  if [[ -z "${CUR[SECURITY_ENCRYPTION_KEYS]}" ]]; then
    CUR[SECURITY_ENCRYPTION_KEYS]="${CUR[SECURITY_ENCRYPTION_ACTIVE_KID]}:$(random_base64 32)"
    ok "generated SECURITY_ENCRYPTION_KEYS (kid ${CUR[SECURITY_ENCRYPTION_ACTIVE_KID]})"
  elif [[ ",${CUR[SECURITY_ENCRYPTION_KEYS]}," != *",${CUR[SECURITY_ENCRYPTION_ACTIVE_KID]}:"* ]]; then
    CUR[SECURITY_ENCRYPTION_KEYS]="${CUR[SECURITY_ENCRYPTION_KEYS]},${CUR[SECURITY_ENCRYPTION_ACTIVE_KID]}:$(random_base64 32)"
    ok "generated a new encryption key for SECURITY_ENCRYPTION_ACTIVE_KID=${CUR[SECURITY_ENCRYPTION_ACTIVE_KID]}"
  else
    ok 'SECURITY_ENCRYPTION_KEYS kept'
  fi
  if [[ -z "${CUR[SECURITY_STATE_SECRET]}" ]]; then
    CUR[SECURITY_STATE_SECRET]="$(random_base64 32)"
    ok 'generated SECURITY_STATE_SECRET'
  else
    ok 'SECURITY_STATE_SECRET kept'
  fi
}

prompts() {
  step 3/13 'Configuration'
  if prompt_interactive; then
    log '  Edit each value in place and press Enter. Empty answers keep an empty value.'
  fi
  prompt_application
  prompt_tenancy
  prompt_database
  prompt_redis
  prompt_storage
  prompt_smtp
  prompt_translation
  prompt_ai
  prompt_logging
  prompt_security
  prompt_services
  generate_secrets
}

# ---------------------------------------------------------------------------------------------
# 4. Write mjolnir.config
# ---------------------------------------------------------------------------------------------

write_config() {
  step 4/13 'Write mjolnir.config'
  local tmp="$MJ_CONFIG.tmp" line key formatted preamble=1
  local -a unknown=()
  : >"$tmp"
  {
    # The example's preamble (everything before the first section rule) is replaced.
    printf '# mjolnir.config — written by script/reconfigure.sh; the only place configuration is\n'
    printf '# edited by hand (spec §5). Edit it and run ./script/reconfigure.sh again, which\n'
    printf '# regenerates every derived file. Gitignored: it holds secrets.\n'
    while IFS= read -r line || [[ -n "$line" ]]; do
      line="${line%$'\r'}"
      if (( preamble )); then
        [[ "$line" == '# ----'* ]] || continue
        preamble=0
        printf '\n'
      fi
      if [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*= ]]; then
        key="${BASH_REMATCH[1]}"
        if ! formatted="$(config_format_value "${CUR[$key]}")"; then
          die 1 "$key: the value cannot be written on one line (it mixes quotes with \$, backticks or backslashes)"
        fi
        printf '%s=%s\n' "$key" "$formatted"
      else
        printf '%s\n' "$line"
      fi
    done <"$MJ_EXAMPLE"
    for key in "${!OLD[@]}"; do
      [[ -v DEF[$key] ]] || is_moved_key "$key" || unknown+=("$key")
    done
    if (( ${#unknown[@]} > 0 )); then
      printf '\n# Keys unknown to this version of Mjolnir, kept from the previous mjolnir.config.\n'
      while IFS= read -r key; do
        warn "unknown key $key kept (not in mjolnir.config.example)"
        printf '%s=%s\n' "$key" "$(config_format_value "${OLD[$key]}")"
      done < <(printf '%s\n' "${unknown[@]}" | sort)
    fi
  } >"$tmp"
  mv -f "$tmp" "$MJ_CONFIG"
  chmod 600 "$MJ_CONFIG" 2>/dev/null || true
  ok "mjolnir.config written ($(hash_config | cut -c1-12), ${#DEF[@]} keys)"
  write_legacy_file
}

# The values for the platform settings import (step 12), outside mjolnir.config.
write_legacy_file() {
  (( ${#LEGACY[@]} > 0 )) || return 0
  mkdir -p "$(dirname "$LEGACY_FILE")"
  local key
  (
    umask 077
    for key in "${!LEGACY[@]}"; do
      printf '%s=%s\n' "$key" "$(config_format_value "${LEGACY[$key]}")"
    done | sort >"$LEGACY_FILE"
  )
  ok "${#LEGACY[@]} value(s) of moved keys set aside for the platform settings import"
}

# ---------------------------------------------------------------------------------------------
# 5. Directories
# ---------------------------------------------------------------------------------------------

create_directories() {
  step 5/13 'Create directories'
  local dir
  for dir in "${CUR[SERVICES_DATA_DIR]}"/{db,storage,mailpit,minio,redis,libretranslate} "${CUR[LOG_DIR]}" .run; do
    if [[ -d "$dir" ]]; then
      skip "$dir exists"
    else
      mkdir -p "$dir"
      ok "created $dir"
    fi
  done
}

# ---------------------------------------------------------------------------------------------
# 6. .gitignore
# ---------------------------------------------------------------------------------------------

verify_gitignore() {
  step 6/13 'Verify .gitignore'
  local required=(mjolnir.config .env '*.env' '!*.env.example' logs/ data/ .run/ node_modules/ dist/ coverage/ packages/api-client/openapi.json infra/observability/prometheus/prometheus.yml)
  local entry added=0
  [[ -f .gitignore ]] || : >.gitignore
  for entry in "${required[@]}"; do
    if ! grep -qxF -- "$entry" .gitignore; then
      [[ -s .gitignore && "$(tail -c1 .gitignore)" != '' ]] && printf '\n' >>.gitignore
      printf '%s\n' "$entry" >>.gitignore
      ok "appended $entry"
      added=1
    fi
  done
  (( added )) || ok '.gitignore complete'
}

# ---------------------------------------------------------------------------------------------
# 7. Install
# ---------------------------------------------------------------------------------------------

install_dependencies() {
  step 7/13 'Install dependencies'
  if [[ -f pnpm-lock.yaml ]] && git ls-files --error-unmatch pnpm-lock.yaml >/dev/null 2>&1 && git diff --quiet -- pnpm-lock.yaml; then
    if pnpm install --frozen-lockfile; then
      ok 'pnpm install --frozen-lockfile'
      return
    fi
    warn 'frozen install failed (package.json changed?); running pnpm install'
  fi
  pnpm install
  ok 'pnpm install'
}

# ---------------------------------------------------------------------------------------------
# 8. Generate
# ---------------------------------------------------------------------------------------------

generate_files() {
  step 8/13 'Generate configuration files'
  pnpm config:generate || die 1 'mjolnir.config has problems; fix them and run ./script/reconfigure.sh again'
}

# ---------------------------------------------------------------------------------------------
# 9. Database
# ---------------------------------------------------------------------------------------------

start_database() {
  step 9/13 'Database'
  if [[ "${CUR[SERVICES_DB_MANAGED]}" == true ]]; then
    if [[ -z "$DOCKER_COMPOSE" ]]; then
      warn 'docker compose is not installed: the managed database was not started'
      warn 'install Docker, or set SERVICES_DB_MANAGED=false and point DB_URL to an external server'
      return
    fi
    ./script/service.sh start db || die 2 'the database did not become healthy'
    return
  fi
  local parts=()
  mapfile -t parts < <(dsn_parts "${CUR[DB_URL]}")
  local host="${parts[2]}" port="${parts[3]:-5432}"
  [[ "${CUR[DB_DRIVER]}" == mariadb && -z "${parts[3]}" ]] && port=3306
  if tcp_open "$host" "$port"; then
    ok "$host:$port accepts connections"
  else
    warn "cannot reach the external database at $host:$port; migrations will fail until it is reachable"
  fi
}

# ---------------------------------------------------------------------------------------------
# 10. Migrate, 11. Seed (spec §5.5 steps 10–11; packages/db/src/cli.ts)
# ---------------------------------------------------------------------------------------------

db_stage_available() { [[ -f packages/db/package.json ]]; }

migrate() {
  step 10/13 'Migrate'
  if ! db_stage_available; then
    skip 'packages/db is missing: nothing to migrate'
    return
  fi
  if [[ "${CUR[SERVICES_DB_MANAGED]}" == true && -z "$DOCKER_COMPOSE" ]]; then
    skip 'database not running (docker compose missing)'
    return
  fi
  pnpm db:migrate:system || die 2 'system migrations failed'
  if [[ "${CUR[TENANCY_MODE]}" == multi ]]; then
    pnpm db:migrate:tenants || die 2 'tenant migrations failed'
  fi
}

seed() {
  step 11/13 'Seed'
  if ! db_stage_available; then
    skip 'packages/db is missing: nothing to seed'
    return
  fi
  if [[ "${CUR[SERVICES_DB_MANAGED]}" == true && -z "$DOCKER_COMPOSE" ]]; then
    skip 'database not running (docker compose missing)'
    return
  fi
  SEED_OUTPUT="$(pnpm seed | tee /dev/stderr)" || die 2 'seed failed'
}

# ---------------------------------------------------------------------------------------------
# 12. Import legacy settings (spec §5.3 "Moved to platform settings")
# ---------------------------------------------------------------------------------------------

import_legacy_settings() {
  step 12/13 'Import legacy settings'
  if [[ ! -s "$LEGACY_FILE" ]]; then
    skip 'nothing to import'
    return
  fi
  if [[ "${CUR[SERVICES_DB_MANAGED]}" == true && -z "$DOCKER_COMPOSE" ]]; then
    warn "database not running: $LEGACY_FILE kept for the next run"
    return
  fi
  pnpm settings:import-legacy --file "$MJ_ROOT/$LEGACY_FILE" || die 2 'legacy settings import failed'
  rm -f "$LEGACY_FILE"
  ok 'moved keys imported into the platform settings (Settings of the system tenant)'
}

# ---------------------------------------------------------------------------------------------
# 13. Summary
# ---------------------------------------------------------------------------------------------

summary() {
  step 13/13 'Summary'
  log "  Panel:        ${CUR[APP_URL]}"
  log "  API:          ${CUR[APP_API_URL]}"
  log "  API docs:     ${CUR[APP_API_URL]%/}/docs"
  log "  Health:       http://${CUR[SERVICES_API_HOST]}:${CUR[SERVICES_API_PORT]}/health/ready"
  [[ "${CUR[SERVICES_MAILPIT_ENABLED]}" == true ]] && log "  Mailpit UI:   http://127.0.0.1:${CUR[SERVICES_MAILPIT_UI_PORT]}"
  [[ "${CUR[SERVICES_MINIO_ENABLED]}" == true ]] && log "  MinIO console: http://127.0.0.1:${CUR[SERVICES_MINIO_CONSOLE_PORT]}"
  [[ "${CUR[SERVICES_OBSERVABILITY_ENABLED]}" == true ]] && log "  Grafana:      http://127.0.0.1:${CUR[SERVICES_GRAFANA_PORT]}"
  [[ "${CUR[SERVICES_OBSERVABILITY_ENABLED]}" == true ]] && log "  Prometheus:   http://127.0.0.1:${CUR[SERVICES_PROMETHEUS_PORT]}"
  if [[ "$SEED_OUTPUT" == *"assword"* ]]; then
    log ''
    log '  First-run credentials (shown once, printed by the seed above):'
    # Only the human lines of the seed: its JSON log lines mention the email too.
    printf '%s\n' "$SEED_OUTPUT" | grep -v '^{' | grep -i 'assword\|email' | sed 's/^/    /'
  fi
  log ''
  log "  Next: ./script/service.sh start"
}

load_values
preflight
report_values
prompts
write_config
create_directories
verify_gitignore
install_dependencies
generate_files
start_database
migrate
seed
import_legacy_settings
summary
