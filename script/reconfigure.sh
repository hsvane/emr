#!/usr/bin/env bash
# script/reconfigure.sh — interactive setup of a Mjolnir checkout (spec §5.7). No parameters.
#
# Asks for every value, generates the secrets that are empty, writes `mjolnir.config`, creates
# the runtime directories, installs dependencies, writes every generated file (§5.5), starts
# the database, migrates and seeds. Idempotent: running it twice without changes rewrites the
# same files and never deletes data.
#
# Non-interactive use (CI, tests): when stdin is not a terminal, or MJOLNIR_ASSUME_DEFAULTS=1 is
# set, every prompt takes its current value (from mjolnir.config) or the example default.
set -euo pipefail

# shellcheck source=script/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$MJ_ROOT"
trap 'rm -f "$MJ_CONFIG.tmp"' EXIT

declare -A DEF=() OLD=() CUR=()
HAD_CONFIG=0
SEED_OUTPUT=''
DOCKER_COMPOSE=''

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
  step 1/12 'Preflight'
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
}

report_values() {
  step 2/12 'Load current values'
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
  ask APP_NAME 'Product name' is_nonempty
  ask APP_ENV 'Environment (development | test | production)' is_enum 'development|test|production'
  ask APP_URL 'Public URL of the panel' is_url
  ask APP_API_URL 'Public URL of the API as seen by browsers' is_url
  ask APP_DEFAULT_LOCALE 'Default locale' is_locale
  ask APP_SUPPORTED_LOCALES 'Supported locales (comma-separated)' is_locale_list
  ask APP_TIMEZONE 'Server time zone (IANA)' is_nonempty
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
  heading 'File storage'
  ask STORAGE_DRIVER 'Storage driver (local | s3)' is_enum 'local|s3'
  if [[ "${CUR[STORAGE_DRIVER]}" == local ]]; then
    ask STORAGE_LOCAL_ROOT 'Local storage root' is_nonempty
  else
    ask SERVICES_MINIO_ENABLED 'Run MinIO (S3-compatible) with docker compose' is_bool
    if [[ "${CUR[SERVICES_MINIO_ENABLED]}" == true ]]; then
      ask SERVICES_MINIO_PORT 'MinIO API port' is_port
      ask SERVICES_MINIO_CONSOLE_PORT 'MinIO console port' is_port
      set_default STORAGE_S3_ENDPOINT "http://127.0.0.1:${CUR[SERVICES_MINIO_PORT]}"
      set_default STORAGE_S3_BUCKET 'mjolnir'
      set_default STORAGE_S3_ACCESS_KEY 'minioadmin'
      set_default STORAGE_S3_SECRET_KEY 'minioadmin'
      CUR[STORAGE_S3_FORCE_PATH_STYLE]=true
    fi
    ask STORAGE_S3_ENDPOINT 'S3 endpoint URL (empty = AWS)' is_url_or_empty
    ask STORAGE_S3_REGION 'S3 region' is_nonempty
    ask STORAGE_S3_BUCKET 'S3 bucket' is_nonempty
    ask STORAGE_S3_ACCESS_KEY 'S3 access key' is_nonempty
    ask STORAGE_S3_SECRET_KEY 'S3 secret key' is_nonempty --secret
    ask STORAGE_S3_FORCE_PATH_STYLE 'Force path-style addressing' is_bool
  fi
  ask STORAGE_MAX_UPLOAD_MB 'Maximum upload size (MB)' is_int
}

prompt_smtp() {
  heading 'Platform SMTP'
  ask SERVICES_MAILPIT_ENABLED 'Run Mailpit (development mail catcher) with docker compose' is_bool
  if [[ "${CUR[SERVICES_MAILPIT_ENABLED]}" == true ]]; then
    ask SERVICES_MAILPIT_SMTP_PORT 'Mailpit SMTP port' is_port
    ask SERVICES_MAILPIT_UI_PORT 'Mailpit web UI port' is_port
    # A local SMTP host follows Mailpit's port; a remote server is left alone.
    case "${CUR[SMTP_HOST]}" in
      ''|127.0.0.1|localhost)
        CUR[SMTP_HOST]=127.0.0.1
        CUR[SMTP_PORT]="${CUR[SERVICES_MAILPIT_SMTP_PORT]}"
        CUR[SMTP_SECURE]=false
        ;;
    esac
  fi
  ask SMTP_HOST 'SMTP host' is_nonempty
  ask SMTP_PORT 'SMTP port' is_port
  ask SMTP_SECURE 'SMTP over TLS (implicit TLS, usually port 465)' is_bool
  ask SMTP_USER 'SMTP user (empty = no authentication)'
  if [[ -n "${CUR[SMTP_USER]}" ]]; then
    ask SMTP_PASSWORD 'SMTP password' '' '' --secret
  else
    CUR[SMTP_PASSWORD]=''
  fi
  ask SMTP_FROM_EMAIL 'Sender address' is_email
  ask SMTP_FROM_NAME 'Sender name' is_nonempty
}

prompt_meta() {
  heading 'Meta (Facebook / Instagram / WhatsApp)'
  ask META_ENABLED 'Enable Meta integrations' is_bool
  if [[ "${CUR[META_ENABLED]}" == true ]]; then
    ask META_APP_ID 'Meta app id' is_nonempty
    ask META_APP_SECRET 'Meta app secret' is_nonempty --secret
    ask META_LOGIN_CONFIG_ID 'Facebook Login configuration id' is_nonempty
    ask META_WA_EMBEDDED_SIGNUP_CONFIG_ID 'WhatsApp embedded signup configuration id (optional)'
    ask META_GRAPH_VERSION 'Graph API version' is_graph_version
  fi
}

prompt_translation() {
  heading 'Translation of user content'
  ask TRANSLATION_DEFAULT_PROVIDER 'Provider (none | libretranslate | deepl | llm)' is_enum 'none|libretranslate|deepl|llm'
  case "${CUR[TRANSLATION_DEFAULT_PROVIDER]}" in
    libretranslate)
      ask SERVICES_LIBRETRANSLATE_ENABLED 'Run LibreTranslate with docker compose' is_bool
      if [[ "${CUR[SERVICES_LIBRETRANSLATE_ENABLED]}" == true ]]; then
        ask SERVICES_LIBRETRANSLATE_PORT 'LibreTranslate port' is_port
        CUR[TRANSLATION_LIBRETRANSLATE_URL]="http://127.0.0.1:${CUR[SERVICES_LIBRETRANSLATE_PORT]}"
      fi
      ask TRANSLATION_LIBRETRANSLATE_URL 'LibreTranslate URL' is_url
      ask TRANSLATION_LIBRETRANSLATE_API_KEY 'LibreTranslate API key (optional)' '' '' --secret
      ;;
    deepl)
      ask TRANSLATION_DEEPL_API_KEY 'DeepL API key' is_nonempty --secret
      ;;
    llm)
      ask TRANSLATION_LLM_BASE_URL 'LLM base URL (OpenAI-compatible)' is_url
      ask TRANSLATION_LLM_API_KEY 'LLM API key' is_nonempty --secret
      ask TRANSLATION_LLM_MODEL 'LLM model' is_nonempty
      ;;
  esac
}

prompt_ai() {
  heading 'AI capabilities'
  ask AI_ENABLED 'Enable AI capabilities' is_bool
  if [[ "${CUR[AI_ENABLED]}" == true ]]; then
    [[ "${CUR[AI_DRIVER]}" == none ]] && CUR[AI_DRIVER]='openai-compatible'
    ask AI_DRIVER 'AI driver (openai-compatible | anthropic)' is_enum 'openai-compatible|anthropic'
    if [[ "${CUR[AI_DRIVER]}" == openai-compatible ]]; then
      ask AI_BASE_URL 'AI base URL' is_url
      ask AI_API_KEY 'AI API key (optional for local servers)' '' '' --secret
    else
      ask AI_BASE_URL 'AI base URL (empty = api.anthropic.com)' is_url_or_empty
      ask AI_API_KEY 'AI API key' is_nonempty --secret
    fi
    ask AI_CHAT_MODEL 'Chat model' is_nonempty
    ask AI_VISION_MODEL 'Vision model (optional)'
    ask AI_SPEECH_BASE_URL 'Speech base URL (optional, OpenAI-compatible)' is_url_or_empty
    if [[ -n "${CUR[AI_SPEECH_BASE_URL]}" ]]; then
      ask AI_SPEECH_API_KEY 'Speech API key (optional)' '' '' --secret
      ask AI_STT_MODEL 'Speech-to-text model (optional)'
      ask AI_TTS_MODEL 'Text-to-speech model (optional)'
    fi
    # Only these hosts may answer an AI call from a private or loopback address (§14.5).
    ask AI_ALLOW_HOSTS 'Self-hosted model hosts allowed on private addresses (comma-separated)'
  fi
}

prompt_logging() {
  heading 'Logging'
  ask LOG_LEVEL 'Log level (trace | debug | info | warn | error | fatal)' is_enum 'trace|debug|info|warn|error|fatal'
  ask LOG_DIR 'Log directory' is_nonempty
  ask LOG_PRETTY 'Pretty-print logs on stdout' is_bool
  ask LOG_PERF_ENABLED 'Write the performance stream (performance.jsonl)' is_bool
  ask LOG_CLIENT_ERRORS_ENABLED 'Accept client error reports from the panel' is_bool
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
  if [[ -z "${CUR[META_WEBHOOK_VERIFY_TOKEN]}" ]]; then
    CUR[META_WEBHOOK_VERIFY_TOKEN]="$(random_hex 24)"
    ok 'generated META_WEBHOOK_VERIFY_TOKEN'
  else
    ok 'META_WEBHOOK_VERIFY_TOKEN kept'
  fi
}

prompts() {
  step 3/12 'Configuration'
  if prompt_interactive; then
    log '  Edit each value in place and press Enter. Empty answers keep an empty value.'
  fi
  prompt_application
  prompt_tenancy
  prompt_database
  prompt_redis
  prompt_storage
  prompt_smtp
  prompt_meta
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
  step 4/12 'Write mjolnir.config'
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
      [[ -v DEF[$key] ]] || unknown+=("$key")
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
}

# ---------------------------------------------------------------------------------------------
# 5. Directories
# ---------------------------------------------------------------------------------------------

create_directories() {
  step 5/12 'Create directories'
  local dir
  for dir in "${CUR[SERVICES_DATA_DIR]}"/{db,storage,mailpit,minio,redis,libretranslate} "${CUR[LOG_DIR]}" .run; do
    if [[ -d "$dir" ]]; then
      skip "$dir exists"
    else
      mkdir -p "$dir"
      ok "created $dir"
    fi
  done
  if [[ "${CUR[STORAGE_DRIVER]}" == local && ! -d "${CUR[STORAGE_LOCAL_ROOT]}" ]]; then
    mkdir -p "${CUR[STORAGE_LOCAL_ROOT]}"
    ok "created ${CUR[STORAGE_LOCAL_ROOT]}"
  fi
}

# ---------------------------------------------------------------------------------------------
# 6. .gitignore
# ---------------------------------------------------------------------------------------------

verify_gitignore() {
  step 6/12 'Verify .gitignore'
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
  step 7/12 'Install dependencies'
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
  step 8/12 'Generate configuration files'
  pnpm config:generate || die 1 'mjolnir.config has problems; fix them and run ./script/reconfigure.sh again'
}

# ---------------------------------------------------------------------------------------------
# 9. Database
# ---------------------------------------------------------------------------------------------

start_database() {
  step 9/12 'Database'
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
  step 10/12 'Migrate'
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
  step 11/12 'Seed'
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
# 12. Summary
# ---------------------------------------------------------------------------------------------

summary() {
  step 12/12 'Summary'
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
summary
