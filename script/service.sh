#!/usr/bin/env bash
# script/service.sh — development services (spec §5.8).
#
#   ./script/service.sh start   [db|infra|api|worker|panel|all]   # default: all
#   ./script/service.sh stop    [db|infra|api|worker|panel|all]
#   ./script/service.sh restart [target]
#   ./script/service.sh status
#   ./script/service.sh logs    [api|worker|panel] [-f]
#
# `infra` is every compose service enabled in SERVICES_* (COMPOSE_PROFILES of infra/.env);
# `db` is the database service alone. `api`, `worker` and `panel` are background Node processes
# with PID files in .run/<name>.pid and output in logs/<name>.out.log.
#
# Exit codes: 0 ok, 1 usage error, 2 a service failed to start or is unhealthy.
set -euo pipefail

# shellcheck source=script/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$MJ_ROOT"

declare -A CFG=()
DOCKER_COMPOSE=''
COMPOSE_FILE=infra/docker-compose.yml
START_TIMEOUT="${MJOLNIR_START_TIMEOUT:-90}"   # seconds to wait for a process to become healthy
STOP_TIMEOUT=15                                # seconds between SIGTERM and SIGKILL (spec §5.8)
FAILED=0

usage() {
  sed -n '4,8p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,3\}//'
  exit 1
}

# ---------------------------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------------------------

load_config() {
  if [[ ! -f "$MJ_CONFIG" ]]; then
    die 2 'mjolnir.config does not exist: run ./script/reconfigure.sh first'
  fi
  config_load "$MJ_CONFIG" CFG
  DOCKER_COMPOSE="$(docker_compose || true)"
}

# start refuses to run on a stale or never-generated configuration (spec §5.6, §5.8).
require_fresh_config() {
  case "$(config_staleness)" in
    fresh) ;;
    missing) die 2 'the generated files were never written (.run/config.hash is missing): run ./script/reconfigure.sh' ;;
    stale)   die 2 'mjolnir.config changed since the generated files were written: run ./script/reconfigure.sh' ;;
    *)       die 2 'mjolnir.config does not exist: run ./script/reconfigure.sh' ;;
  esac
}

cfg() { printf '%s' "${CFG[$1]-}"; }
cfg_true() { [[ "${CFG[$1]-}" == true ]]; }

# Host used for local health checks: a wildcard bind is probed on the loopback address.
api_host() {
  local host; host="$(cfg SERVICES_API_HOST)"
  case "$host" in ''|0.0.0.0|::|'[::]') printf '127.0.0.1' ;; *) printf '%s' "$host" ;; esac
}
api_port()   { cfg SERVICES_API_PORT; }
panel_port() { cfg SERVICES_PANEL_PORT; }
api_health_url()   { printf 'http://%s:%s/health/ready' "$(api_host)" "$(api_port)"; }
panel_health_url() { printf 'http://127.0.0.1:%s/' "$(panel_port)"; }

# ---------------------------------------------------------------------------------------------
# Compose services
# ---------------------------------------------------------------------------------------------

compose() { $DOCKER_COMPOSE --project-directory infra --env-file infra/.env -f "$COMPOSE_FILE" "$@"; }

db_service() { cfg DB_DRIVER; }

# infra_services — the compose services enabled by SERVICES_*, one per line, database first.
infra_services() {
  cfg_true SERVICES_DB_MANAGED            && db_service && printf '\n'
  cfg_true SERVICES_MAILPIT_ENABLED       && printf 'mailpit\n'
  cfg_true SERVICES_MINIO_ENABLED         && printf 'minio\n'
  cfg_true SERVICES_REDIS_ENABLED         && printf 'redis\n'
  cfg_true SERVICES_LIBRETRANSLATE_ENABLED && printf 'libretranslate\n'
  if cfg_true SERVICES_OBSERVABILITY_ENABLED; then
    printf 'loki\nalloy\nprometheus\ngrafana\n'
  fi
  return 0
}

# service_port <service> — the host port a compose service publishes (for status).
service_port() {
  case "$1" in
    postgres|mariadb) cfg SERVICES_DB_PORT ;;
    mailpit)        printf '%s,%s' "$(cfg SERVICES_MAILPIT_SMTP_PORT)" "$(cfg SERVICES_MAILPIT_UI_PORT)" ;;
    minio)          printf '%s,%s' "$(cfg SERVICES_MINIO_PORT)" "$(cfg SERVICES_MINIO_CONSOLE_PORT)" ;;
    redis)          cfg SERVICES_REDIS_PORT ;;
    libretranslate) cfg SERVICES_LIBRETRANSLATE_PORT ;;
    prometheus)     cfg SERVICES_PROMETHEUS_PORT ;;
    grafana)        cfg SERVICES_GRAFANA_PORT ;;
    *)              printf -- '-' ;;
  esac
}

# local_host <host> — the host name to print in a local URL: loopback and wildcard binds are
# reachable as localhost.
local_host() {
  case "$1" in ''|127.0.0.1|0.0.0.0|::|'[::]'|'::1'|'[::1]') printf 'localhost' ;; *) printf '%s' "$1" ;; esac
}

# with_public_url <local-url> <public-url> — the local URL, plus the public one (APP_URL,
# APP_API_URL) when it points somewhere else, e.g. the API behind the panel's /api proxy.
with_public_url() {
  if [[ -n "$2" && "${2%/}" != "${1%/}" ]]; then printf '%s, %s (public)' "$1" "${2%/}"; else printf '%s' "$1"; fi
}

# service_url <service> — where a service is reached from the host (for status); "-" when it
# publishes nothing (loki, alloy, the worker).
service_url() {
  case "$1" in
    postgres)       printf 'postgres://localhost:%s' "$(cfg SERVICES_DB_PORT)" ;;
    mariadb)        printf 'mysql://localhost:%s' "$(cfg SERVICES_DB_PORT)" ;;
    mailpit)        printf 'http://localhost:%s, smtp://localhost:%s' "$(cfg SERVICES_MAILPIT_UI_PORT)" "$(cfg SERVICES_MAILPIT_SMTP_PORT)" ;;
    minio)          printf 'http://localhost:%s (console), http://localhost:%s (S3 API)' "$(cfg SERVICES_MINIO_CONSOLE_PORT)" "$(cfg SERVICES_MINIO_PORT)" ;;
    redis)          printf 'redis://localhost:%s' "$(cfg SERVICES_REDIS_PORT)" ;;
    libretranslate) printf 'http://localhost:%s' "$(cfg SERVICES_LIBRETRANSLATE_PORT)" ;;
    prometheus)     printf 'http://localhost:%s' "$(cfg SERVICES_PROMETHEUS_PORT)" ;;
    grafana)        printf 'http://localhost:%s' "$(cfg SERVICES_GRAFANA_PORT)" ;;
    api)            with_public_url "http://$(local_host "$(cfg SERVICES_API_HOST)"):$(api_port)" "$(cfg APP_API_URL)" ;;
    panel)          with_public_url "http://localhost:$(panel_port)" "$(cfg APP_URL)" ;;
    *)              printf -- '-' ;;
  esac
}

# compose_state <service> — "<state> <health>" from the container: running/exited/absent and
# healthy/unhealthy/starting/none. Empty output when docker is unavailable.
compose_state() {
  local id
  id="$(compose ps -q "$1" 2>/dev/null | head -n 1 || true)"
  if [[ -z "$id" ]]; then printf 'absent none'; return 0; fi
  docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2>/dev/null ||
    printf 'absent none'
}

require_compose() {
  if [[ -z "$DOCKER_COMPOSE" ]]; then
    err 'docker compose is not installed but managed services are enabled (SERVICES_DB_MANAGED, SERVICES_MAILPIT_ENABLED, ...)'
    err 'install Docker (https://docs.docker.com/get-docker/) or disable them with ./script/reconfigure.sh'
    return 1
  fi
  [[ -f infra/.env ]] || die 2 'infra/.env is missing: run ./script/reconfigure.sh'
}

# start_compose <service...> — `up -d --wait` returns non-zero when a health check fails.
start_compose() {
  (( $# > 0 )) || { skip 'no managed services enabled'; return 0; }
  require_compose || { FAILED=1; return 0; }
  info "docker compose up $*"
  if compose up -d --wait --wait-timeout "$START_TIMEOUT" "$@"; then
    local svc
    for svc in "$@"; do ok "$svc $(compose_state "$svc")"; done
  else
    err "compose services did not become healthy: $*"
    FAILED=1
  fi
}

# stop_compose <service...> — `docker compose stop` never removes volumes (spec §5.8).
stop_compose() {
  (( $# > 0 )) || { skip 'no managed services enabled'; return 0; }
  if [[ -z "$DOCKER_COMPOSE" ]]; then skip 'docker compose is not installed'; return 0; fi
  [[ -f infra/.env ]] || { skip 'infra/.env is missing'; return 0; }
  info "docker compose stop $*"
  compose stop -t "$STOP_TIMEOUT" "$@" || { err "failed to stop: $*"; FAILED=1; }
}

# ---------------------------------------------------------------------------------------------
# Node processes
# ---------------------------------------------------------------------------------------------

pid_file() { printf '.run/%s.pid' "$1"; }
winpid_file() { printf '.run/%s.winpid' "$1"; }
log_file() { printf '%s/%s.out.log' "$(cfg LOG_DIR)" "$1"; }

proc_command() {
  case "$1" in
    api)    printf 'pnpm --filter @mjolnir/api dev' ;;
    worker) printf 'pnpm --filter @mjolnir/api dev:worker' ;;
    panel)  printf 'pnpm --filter @mjolnir/adminpanel dev' ;;
  esac
}

proc_pid() {
  local file; file="$(pid_file "$1")"
  [[ -f "$file" ]] && tr -d '[:space:]' <"$file" || true
}

proc_running() {
  local pid; pid="$(proc_pid "$1")"
  [[ -n "$pid" ]] && pid_alive "$pid"
}

proc_port() {
  case "$1" in
    api) api_port ;;
    worker) printf -- '-' ;;
    panel) panel_port ;;
  esac
}

# proc_health <name> — "healthy" | "unhealthy" | "-" (the worker has no HTTP endpoint).
proc_health() {
  local status
  case "$1" in
    api)
      status="$(http_status "$(api_health_url)")"
      [[ "$status" == 200 ]] && printf 'healthy' || printf 'unhealthy (%s)' "$status"
      ;;
    panel)
      status="$(http_status "$(panel_health_url)")"
      [[ "$status" == 200 ]] && printf 'healthy' || printf 'unhealthy (%s)' "$status"
      ;;
    *) printf -- '-' ;;
  esac
}

# wait_healthy <name> — polls the health check until it passes or START_TIMEOUT elapses.
wait_healthy() {
  local name="$1" waited=0
  while (( waited < START_TIMEOUT )); do
    if ! proc_running "$name"; then
      err "$name exited during start-up; last lines of $(log_file "$name"):"
      tail -n 20 "$(log_file "$name")" 2>/dev/null | sed 's/^/    /' >&2
      return 1
    fi
    [[ "$(proc_health "$name")" == healthy ]] && return 0
    sleep 1
    waited=$((waited + 1))
  done
  err "$name did not become healthy within ${START_TIMEOUT}s ($(proc_health "$name")); see $(log_file "$name")"
  return 1
}

# start_proc <name> — spawns the process detached; stdout and stderr go to logs/<name>.out.log.
start_proc() {
  local name="$1" cmd pid log
  if proc_running "$name"; then
    skip "$name already running (pid $(proc_pid "$name"))"
    return 0
  fi
  cmd="$(proc_command "$name")"
  log="$(log_file "$name")"
  mkdir -p .run "$(cfg LOG_DIR)"
  info "starting $name: $cmd"
  printf '\n----- %s start %s -----\n' "$name" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$log"
  # shellcheck disable=SC2086
  nohup $cmd >>"$log" 2>&1 </dev/null &
  pid=$!
  printf '%s\n' "$pid" >"$(pid_file "$name")"
  # Git Bash: keep the Windows pid too, so stop can take down the whole process tree.
  if is_windows && [[ -r "/proc/$pid/winpid" ]]; then
    cat "/proc/$pid/winpid" >"$(winpid_file "$name")"
  fi
  case "$name" in
    worker)
      sleep 2
      if proc_running "$name"; then ok "$name running (pid $pid, log $log)"; else
        err "$name exited during start-up; last lines of $log:"
        tail -n 20 "$log" 2>/dev/null | sed 's/^/    /' >&2
        FAILED=1
      fi
      ;;
    *)
      if wait_healthy "$name"; then ok "$name healthy (pid $pid, port $(proc_port "$name"), log $log)"; else FAILED=1; fi
      ;;
  esac
}

# stop_proc <name> — SIGTERM, up to STOP_TIMEOUT seconds, then SIGKILL (spec §5.8). Under
# Git Bash the PID is an MSYS wrapper whose Node children would survive a signal, so the
# Windows process tree is terminated with taskkill instead.
stop_proc() {
  local name="$1" pid winpid waited=0
  pid="$(proc_pid "$name")"
  if [[ -z "$pid" ]] || ! pid_alive "$pid"; then
    skip "$name is not running"
    rm -f "$(pid_file "$name")" "$(winpid_file "$name")"
    return 0
  fi
  info "stopping $name (pid $pid)"
  if is_windows && [[ -f "$(winpid_file "$name")" ]] && has_cmd taskkill; then
    winpid="$(tr -d '[:space:]' <"$(winpid_file "$name")")"
    taskkill //PID "$winpid" //T //F >/dev/null 2>&1 || true
  else
    kill -TERM "$pid" 2>/dev/null || true
  fi
  while pid_alive "$pid" && (( waited < STOP_TIMEOUT )); do
    sleep 1
    waited=$((waited + 1))
  done
  if pid_alive "$pid"; then
    warn "$name did not exit after ${STOP_TIMEOUT}s; sending SIGKILL"
    kill -KILL "$pid" 2>/dev/null || true
    sleep 1
  fi
  if pid_alive "$pid"; then
    err "$name (pid $pid) is still alive"
    FAILED=1
  else
    ok "$name stopped"
    rm -f "$(pid_file "$name")" "$(winpid_file "$name")"
  fi
}

# ---------------------------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------------------------

cmd_start() {
  local target="${1:-all}"
  require_fresh_config
  local -a services=()
  mapfile -t services < <(infra_services)
  case "$target" in
    db)
      cfg_true SERVICES_DB_MANAGED || { skip 'SERVICES_DB_MANAGED=false: the database is external'; return 0; }
      start_compose "$(db_service)"
      ;;
    infra) start_compose "${services[@]}" ;;
    api) start_proc api ;;
    worker)
      cfg_true SERVICES_WORKER_ENABLED || { skip 'SERVICES_WORKER_ENABLED=false'; return 0; }
      start_proc worker
      ;;
    panel) start_proc panel ;;
    all)
      # Order (spec §5.8): infra, database health, api, worker, panel.
      start_compose "${services[@]}"
      start_proc api
      if cfg_true SERVICES_WORKER_ENABLED; then start_proc worker; else skip 'worker disabled (SERVICES_WORKER_ENABLED=false)'; fi
      start_proc panel
      ;;
    *) usage ;;
  esac
}

cmd_stop() {
  local target="${1:-all}"
  local -a services=()
  mapfile -t services < <(infra_services)
  case "$target" in
    db)
      cfg_true SERVICES_DB_MANAGED || { skip 'SERVICES_DB_MANAGED=false: the database is external'; return 0; }
      stop_compose "$(db_service)"
      ;;
    infra) stop_compose "${services[@]}" ;;
    api|worker|panel) stop_proc "$target" ;;
    all)
      stop_proc panel
      stop_proc worker
      stop_proc api
      stop_compose "${services[@]}"
      ;;
    *) usage ;;
  esac
}

# status_row <name> <state> <pid> <port> <health> <log> <url> — the LOG column is as wide as
# cmd_status's log_width (the log paths depend on LOG_DIR).
status_row() { printf '%-16s %-10s %-8s %-11s %-18s %-*s %s\n' "$1" "$2" "$3" "$4" "$5" "$log_width" "$6" "$7"; }

cmd_status() {
  local -a services=()
  local name state pid port health log staleness unhealthy=0 log_width=19
  mapfile -t services < <(infra_services)
  for name in api worker panel; do
    log="$(log_file "$name")"
    (( ${#log} <= log_width )) || log_width=${#log}
  done
  status_row NAME STATE PID PORT HEALTH LOG URL
  for name in "${services[@]}"; do
    if [[ -z "$DOCKER_COMPOSE" ]]; then
      status_row "$name" unavailable - "$(service_port "$name")" 'docker missing' - "$(service_url "$name")"
      continue
    fi
    read -r state health < <(compose_state "$name")
    case "$state/$health" in
      running/healthy|running/none) status_row "$name" running - "$(service_port "$name")" "$health" 'docker compose logs' "$(service_url "$name")" ;;
      running/*) status_row "$name" unhealthy - "$(service_port "$name")" "$health" 'docker compose logs' "$(service_url "$name")"; unhealthy=1 ;;
      *) status_row "$name" stopped - "$(service_port "$name")" - - "$(service_url "$name")" ;;
    esac
  done
  for name in api worker panel; do
    log="$(log_file "$name")"
    port="$(proc_port "$name")"
    if proc_running "$name"; then
      pid="$(proc_pid "$name")"
      health="$(proc_health "$name")"
      if [[ "$health" == healthy || "$health" == - ]]; then state=running; else state=unhealthy; unhealthy=1; fi
      status_row "$name" "$state" "$pid" "$port" "$health" "$log" "$(service_url "$name")"
    else
      status_row "$name" stopped - "$port" - "$log" "$(service_url "$name")"
    fi
  done
  staleness="$(config_staleness)"
  printf '\nconfig: mjolnir.config is %s' "$staleness"
  case "$staleness" in
    fresh) printf ' (generated files match)\n' ;;
    *) printf ' — run ./script/reconfigure.sh\n' ;;
  esac
  (( unhealthy == 0 )) || FAILED=1
}

cmd_logs() {
  local follow='' name='' arg
  local -a files=()
  for arg in "$@"; do
    case "$arg" in
      -f|--follow) follow=1 ;;
      api|worker|panel) name="$arg" ;;
      *) usage ;;
    esac
  done
  if [[ -n "$name" ]]; then
    files=("$(log_file "$name")")
  else
    for name in api worker panel; do [[ -f "$(log_file "$name")" ]] && files+=("$(log_file "$name")"); done
  fi
  (( ${#files[@]} > 0 )) || die 2 "no log files yet under $(cfg LOG_DIR)/"
  if [[ -n "$follow" ]]; then tail -n 50 -F "${files[@]}"; else tail -n 100 "${files[@]}"; fi
}

main() {
  local command="${1:-}"
  [[ -n "$command" ]] || usage
  shift
  load_config
  case "$command" in
    start)   [[ $# -le 1 ]] || usage; cmd_start "${1:-all}" ;;
    stop)    [[ $# -le 1 ]] || usage; cmd_stop "${1:-all}" ;;
    restart) [[ $# -le 1 ]] || usage; cmd_stop "${1:-all}"; FAILED=0; cmd_start "${1:-all}" ;;
    status)  [[ $# -eq 0 ]] || usage; cmd_status ;;
    logs)    cmd_logs "$@" ;;
    -h|--help|help) usage ;;
    *) err "unknown command: $command"; usage ;;
  esac
  (( FAILED == 0 )) || exit 2
}

main "$@"
