#!/usr/bin/env bash
# deploy/ship.sh <out-dir> <tag> — upload a packaged release (deploy/package.sh) over SSH and run
# deploy/release.sh on the host (spec §8.5 order).
#
# Used by .github/workflows/cd.yml (production) and by script/local-release.sh (the Docker
# replica of the host), so both go through the same steps. Environment:
#   DEPLOY_HOST, DEPLOY_USER, DEPLOY_PORT   where to connect
#   DEPLOY_PATH                             deploy directory, relative to the user's home
#   SSH_OPTS                                key, pinned known_hosts, key-only options
set -euo pipefail

OUT="${1:?usage: ship.sh <out-dir> <tag>}"
TAG="${2:?usage: ship.sh <out-dir> <tag>}"
: "${DEPLOY_HOST:?}" "${DEPLOY_USER:?}" "${DEPLOY_PORT:?}" "${DEPLOY_PATH:?}" "${SSH_OPTS:?}"
for f in "$TAG.tgz" release.sh api.env db.env; do
  [[ -f "$OUT/$f" ]] || { echo "ship.sh: missing $OUT/$f" >&2; exit 1; }
done

remote="$DEPLOY_USER@$DEPLOY_HOST"
# shellcheck disable=SC2086  # SSH_OPTS is a list of options
ssh $SSH_OPTS -p "$DEPLOY_PORT" "$remote" \
  "mkdir -p '$DEPLOY_PATH/incoming' '$DEPLOY_PATH/env' && chmod 700 '$DEPLOY_PATH/env'"
# shellcheck disable=SC2086
scp $SSH_OPTS -P "$DEPLOY_PORT" "$OUT/$TAG.tgz" "$OUT/release.sh" "$remote:$DEPLOY_PATH/incoming/"
# shellcheck disable=SC2086
scp $SSH_OPTS -P "$DEPLOY_PORT" "$OUT/api.env" "$remote:$DEPLOY_PATH/env/api.env"
# shellcheck disable=SC2086
scp $SSH_OPTS -P "$DEPLOY_PORT" "$OUT/db.env" "$remote:$DEPLOY_PATH/env/db.env"
# shellcheck disable=SC2086
ssh $SSH_OPTS -p "$DEPLOY_PORT" "$remote" "cd '$DEPLOY_PATH' && bash incoming/release.sh '$TAG'"
