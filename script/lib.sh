#!/usr/bin/env bash
# script/lib.sh — helpers shared by reconfigure.sh and service.sh (spec §5.7, §5.8).
#
# Sourced, never executed. Needs bash >= 4 (Git Bash on Windows, any Linux bash, WSL).
# Everything here is plain POSIX tooling plus bash builtins: no python, no jq, no perl.

if [[ -z "${BASH_VERSINFO[0]:-}" || "${BASH_VERSINFO[0]}" -lt 4 ]]; then
  echo "error: bash >= 4 is required (on Windows use Git Bash or WSL)" >&2
  exit 2
fi

# Repository root: the parent of the directory that holds this file.
MJ_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MJ_CONFIG="$MJ_ROOT/mjolnir.config"
MJ_EXAMPLE="$MJ_ROOT/mjolnir.config.example"
MJ_HASH_FILE="$MJ_ROOT/.run/config.hash"

# ---------------------------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------------------------

if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
  C_RESET=$'\033[0m' C_BOLD=$'\033[1m' C_DIM=$'\033[2m'
  C_RED=$'\033[31m' C_GREEN=$'\033[32m' C_YELLOW=$'\033[33m' C_BLUE=$'\033[34m'
else
  C_RESET='' C_BOLD='' C_DIM='' C_RED='' C_GREEN='' C_YELLOW='' C_BLUE=''
fi

log()  { printf '%s\n' "$*"; }
info() { printf '%s==>%s %s\n' "$C_BLUE" "$C_RESET" "$*"; }
ok()   { printf '%s  ok%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
skip() { printf '%sskip%s %s\n' "$C_DIM" "$C_RESET" "$*"; }
warn() { printf '%swarning:%s %s\n' "$C_YELLOW" "$C_RESET" "$*" >&2; }
err()  { printf '%serror:%s %s\n' "$C_RED" "$C_RESET" "$*" >&2; }
# die [code] message... — exit code defaults to 2 (spec §5.8: "failed to start or unhealthy").
die() {
  local code=2
  if [[ "$1" =~ ^[0-9]+$ ]]; then code=$1; shift; fi
  err "$*"
  exit "$code"
}
step() { printf '\n%s%s[%s]%s %s\n' "$C_BOLD" "$C_BLUE" "$1" "$C_RESET" "$2"; }
heading() { printf '\n%s%s%s\n' "$C_BOLD" "$*" "$C_RESET"; }

# ---------------------------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------------------------

has_cmd() { command -v "$1" >/dev/null 2>&1; }

# require_cmd <name> [hint] — dies with the install hint when the command is missing.
require_cmd() {
  if ! has_cmd "$1"; then
    die "'$1' is required but not found on PATH.${2:+ $2}"
  fi
}

# node_major — major version of the node on PATH (0 when missing).
node_major() {
  local version
  version="$(node --version 2>/dev/null || true)"
  version="${version#v}"
  printf '%s' "${version%%.*}"
}

# docker_compose — the compose command, "docker compose" (v2) or "docker-compose" (v1).
docker_compose() {
  if docker compose version >/dev/null 2>&1; then
    printf 'docker compose'
  elif has_cmd docker-compose; then
    printf 'docker-compose'
  else
    return 1
  fi
}

# is_windows — true under Git Bash / MSYS / Cygwin.
is_windows() { [[ "$(uname -s 2>/dev/null)" == MINGW* || "$(uname -s 2>/dev/null)" == MSYS* || "$(uname -s 2>/dev/null)" == CYGWIN* ]]; }

# ---------------------------------------------------------------------------------------------
# Hashing (spec §5.6): the hex SHA-256 of the raw bytes, identical to sha256sum(1).
# ---------------------------------------------------------------------------------------------

hash_file() {
  if has_cmd sha256sum; then
    sha256sum "$1" | cut -d ' ' -f 1
  elif has_cmd shasum; then
    shasum -a 256 "$1" | cut -d ' ' -f 1
  elif has_cmd openssl; then
    openssl dgst -sha256 "$1" | sed 's/^.*= *//'
  else
    die "no sha256 tool found (sha256sum, shasum or openssl)"
  fi
}

# hash_config — hash of mjolnir.config, empty when the file does not exist.
hash_config() {
  [[ -f "$MJ_CONFIG" ]] || return 0
  hash_file "$MJ_CONFIG"
}

# config_staleness — "fresh" | "stale" | "missing" (no .run/config.hash) | "none" (no mjolnir.config)
config_staleness() {
  [[ -f "$MJ_CONFIG" ]] || { printf 'none'; return 0; }
  [[ -f "$MJ_HASH_FILE" ]] || { printf 'missing'; return 0; }
  local recorded
  recorded="$(tr -d '[:space:]' <"$MJ_HASH_FILE")"
  if [[ "$recorded" == "$(hash_config)" ]]; then printf 'fresh'; else printf 'stale'; fi
}

# ---------------------------------------------------------------------------------------------
# mjolnir.config reading (spec §5.2) — mirrors packages/config/src/parse.ts
# ---------------------------------------------------------------------------------------------

# config_load <file> [array] — fills the associative array (default CFG) with KEY=VALUE pairs.
# Quotes are stripped, `#` comments ignored, later keys win. The file is never sourced.
config_load() {
  local file="$1" name="${2:-CFG}" line key value quote rest
  local -n target="$name"
  [[ -f "$file" ]] || die "cannot read $file"
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line%"${line##*[![:space:]]}"}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" == *=* ]] || die "$file: expected KEY=VALUE, got \"$line\""
    key="${line%%=*}"
    key="${key#export }"
    key="${key%"${key##*[![:space:]]}"}"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "$file: invalid key \"$key\""
    value="${line#*=}"
    value="${value#"${value%%[![:space:]]*}"}"
    quote="${value:0:1}"
    if [[ "$quote" == '"' || "$quote" == "'" ]]; then
      value="${value:1}"
      [[ "$value" == *"$quote"* ]] || die "$file: unterminated $quote quote for $key"
      # Only a comment may follow the closing quote (mirrors packages/config parseValue).
      rest="${value#*"$quote"}"
      rest="${rest#"${rest%%[![:space:]]*}"}"
      [[ -z "$rest" || "$rest" == \#* ]] || die "$file: unexpected text after closing quote for $key: \"$rest\""
      value="${value%%"$quote"*}"
    else
      # Unquoted: a `#` preceded by whitespace starts a trailing comment.
      value="$(printf '%s' "$value" | sed -E 's/[[:space:]]+#.*$//')"
      value="${value%"${value##*[![:space:]]}"}"
    fi
    target["$key"]="$value"
  done <"$file"
}

# config_keys <file> — the keys of a config file, in file order, one per line.
config_keys() {
  sed -E -n 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=.*$/\2/p' "$1"
}

# config_format_value <value> — quotes a value the way packages/config does (formatConfigValue).
config_format_value() {
  local value="$1"
  if [[ -z "$value" ]]; then
    printf ''
  elif [[ "$value" =~ ^[A-Za-z0-9_./:@+,=%-]+$ ]]; then
    printf '%s' "$value"
  elif [[ "$value" != *"'"* ]]; then
    printf "'%s'" "$value"
  elif [[ "$value" != *'"'* && "$value" != *'$'* && "$value" != *'`'* && "$value" != *'\'* ]]; then
    printf '"%s"' "$value"
  else
    return 1
  fi
}

# ---------------------------------------------------------------------------------------------
# Validators — each takes the value (and sometimes a second argument) and returns 0/1.
# ---------------------------------------------------------------------------------------------

is_int()  { [[ "$1" =~ ^[0-9]+$ ]]; }
is_bool() { [[ "$1" == true || "$1" == false ]]; }
is_port() { is_int "$1" && (( 10#$1 >= 1 && 10#$1 <= 65535 )); }
is_url()  { [[ "$1" =~ ^https?://[^/[:space:]]+(/[^[:space:]]*)?$ ]]; }
is_hostname() { [[ "$1" =~ ^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$ ]]; }
is_nonempty() { [[ -n "$1" ]]; }
# is_enum <value> <a|b|c>
is_enum() { [[ "|$2|" == *"|$1|"* ]]; }
# is_dsn <value> <driver> — scheme must match DB_DRIVER (postgres → postgres/postgresql, mariadb → mysql/mariadb)
is_dsn() {
  local scheme="${1%%://*}"
  [[ "$1" == *://* ]] || return 1
  case "$2" in
    postgres) is_enum "${scheme,,}" 'postgres|postgresql' ;;
    mariadb)  is_enum "${scheme,,}" 'mysql|mariadb' ;;
    *) return 1 ;;
  esac
}
is_redis_url() { [[ "$1" =~ ^rediss?:// ]]; }
is_locale() { [[ "$1" =~ ^[a-z]{2,3}(-[A-Za-z0-9]+)*$ ]]; }
is_path_prefix() { [[ "$1" =~ ^/[A-Za-z0-9_-]+$ ]]; }

# ---------------------------------------------------------------------------------------------
# Prompts (spec §5.7 step 3)
# ---------------------------------------------------------------------------------------------

# When stdin is not a terminal (CI, `yes '' | ./script/reconfigure.sh`) every prompt takes its
# default. MJOLNIR_ASSUME_DEFAULTS=1 forces the same behaviour on a terminal.
prompt_interactive() { [[ -t 0 && -z "${MJOLNIR_ASSUME_DEFAULTS:-}" ]]; }

# prompt <VAR> <label> <default> [validator [validator-arg]] [--secret]
# Secrets are read without echo; Enter keeps the current value and "-" clears it.
# Pre-fills the default with `read -e -i` so the user edits it in place. Re-asks until the
# validator accepts the value. With a non-interactive stdin the default is used (and validated).
prompt() {
  local __secret='' __args=() __arg
  for __arg in "$@"; do
    if [[ "$__arg" == --secret ]]; then __secret=1; else __args+=("$__arg"); fi
  done
  local __label="${__args[1]}" __default="${__args[2]:-}" __validator="${__args[3]:-}" __varg="${__args[4]:-}" __answer
  # Nameref to the caller's variable; every local here is prefixed so it cannot shadow it.
  local -n __out="${__args[0]}"
  while true; do
    if prompt_interactive; then
      if [[ -n "$__secret" ]]; then
        read -r -s -p "  $__label [${__default:+Enter keeps the current value, }- clears it]: " __answer </dev/tty
        printf '\n'
        if [[ "$__answer" == '-' ]]; then __answer=''; elif [[ -z "$__answer" ]]; then __answer="$__default"; fi
      else
        read -r -e -i "$__default" -p "  $__label: " __answer </dev/tty
      fi
    else
      __answer="$__default"
      if [[ -n "$__secret" ]]; then
        printf '  %s: %s\n' "$__label" "${__answer:+********}"
      else
        printf '  %s: %s\n' "$__label" "$__answer"
      fi
    fi
    if [[ -z "$__validator" ]] || "$__validator" "$__answer" "$__varg"; then
      __out="$__answer"
      return 0
    fi
    err "invalid value for $__label${__varg:+ ($__varg)}"
    prompt_interactive || exit 1
  done
}

# prompt_bool <VAR> <label> <default>
prompt_bool() { prompt "$1" "$2 (true/false)" "$3" is_bool; }

# prompt_enum <VAR> <label> <default> <a|b|c>
prompt_enum() { prompt "$1" "$2 (${4//|/ | })" "$3" is_enum "$4"; }

# confirm <question> [default y|n] — returns 0 for yes.
confirm() {
  local answer default="${2:-y}"
  if ! prompt_interactive; then
    [[ "$default" == y ]]
    return
  fi
  read -r -p "  $1 [$([[ "$default" == y ]] && printf 'Y/n' || printf 'y/N')] " answer </dev/tty
  answer="${answer:-$default}"
  [[ "${answer,,}" == y* ]]
}

# ---------------------------------------------------------------------------------------------
# URL helpers (DSN composition in reconfigure.sh)
# ---------------------------------------------------------------------------------------------

# url_encode <text> — percent-encodes everything outside the unreserved set (RFC 3986).
url_encode() {
  local LC_ALL=C
  local text="$1" i char
  for (( i = 0; i < ${#text}; i++ )); do
    char="${text:i:1}"
    case "$char" in
      [A-Za-z0-9._~-]) printf '%s' "$char" ;;
      *) printf '%%%02X' "'$char" ;;
    esac
  done
}

# url_decode <text> — decodes %XX sequences.
url_decode() {
  local text="${1//+/ }"
  printf '%b' "${text//%/\\x}"
}

# dsn_parts <dsn> — prints "user password host port database" decoded, one per line.
# Passwords may contain anything once encoded, so this only splits on the URL structure.
dsn_parts() {
  local rest="${1#*://}" auth='' hostport user='' password='' host port database
  if [[ "$rest" == *@* ]]; then
    auth="${rest%@*}"
    rest="${rest##*@}"
  fi
  hostport="${rest%%/*}"
  database="${rest#*/}"
  [[ "$database" == "$rest" ]] && database=''
  database="${database%%\?*}"
  if [[ "$auth" == *:* ]]; then
    user="${auth%%:*}"
    password="${auth#*:}"
  else
    user="$auth"
  fi
  host="${hostport%%:*}"
  port="${hostport#*:}"
  [[ "$port" == "$hostport" ]] && port=''
  printf '%s\n%s\n%s\n%s\n%s\n' "$(url_decode "$user")" "$(url_decode "$password")" "$host" "$port" "$(url_decode "$database")"
}

# ---------------------------------------------------------------------------------------------
# Secrets (spec §5.7 step 3): generated with openssl when empty.
# ---------------------------------------------------------------------------------------------

random_base64() { openssl rand -base64 "${1:-32}" | tr -d '\r\n'; }
random_hex()    { openssl rand -hex "${1:-24}" | tr -d '\r\n'; }

# ---------------------------------------------------------------------------------------------
# Network helpers used by service.sh
# ---------------------------------------------------------------------------------------------

# http_status <url> — HTTP status code, "000" when unreachable. Needs curl.
http_status() {
  local code
  # curl already writes "000" when it cannot connect, then exits non-zero.
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time "${2:-3}" "$1" 2>/dev/null)" || true
  printf '%s' "${code:-000}"
}

# tcp_open <host> <port> — true when something listens there (bash /dev/tcp, no nc needed).
tcp_open() {
  (exec 3<>"/dev/tcp/$1/$2") 2>/dev/null
}

# pid_alive <pid> — true when a process with that PID exists (Windows PIDs from Git Bash included).
pid_alive() {
  [[ -n "$1" ]] || return 1
  if kill -0 "$1" 2>/dev/null; then return 0; fi
  # Git Bash: `kill -0` only sees MSYS processes; fall back to the Windows process table.
  if is_windows && has_cmd tasklist; then
    tasklist //FI "PID eq $1" 2>/dev/null | grep -q "^[^ ]* *$1 " && return 0
  fi
  return 1
}
