#!/usr/bin/env bash
# deploy/package.sh <out-dir> <tag> — build the API and the panel and package a release.
#
# Used by .github/workflows/cd.yml and by script/local-release.sh, so the local replica gets the
# very same artifact production does. Runs at the repository root after `pnpm install`, with the
# target's mjolnir.config in place. Writes to <out-dir>:
#   <tag>.tgz         source tree (git-tracked files plus untracked, non-ignored ones: never
#                     node_modules or secrets) + apps/api/dist + apps/adminpanel/dist
#   api.env, db.env   generated from mjolnir.config (spec §5.5); shipped apart from the tarball
#   release.sh        the host-side installer (deploy/release.sh)
set -euo pipefail

OUT="${1:?usage: package.sh <out-dir> <tag>}"
TAG="${2:?usage: package.sh <out-dir> <tag>}"
[[ "$TAG" =~ ^[A-Za-z0-9]{7,64}$ ]] || { echo "package.sh: invalid tag: $TAG" >&2; exit 1; }
[[ -f mjolnir.config ]] || { echo "package.sh: no mjolnir.config at $(pwd)" >&2; exit 1; }

# config:validate fails the release before anything is built or shipped.
pnpm config:validate mjolnir.config
pnpm config:generate
pnpm exec turbo run build --filter=@mjolnir/api --filter=@mjolnir/adminpanel

# Apache rules of the panel docroot (API proxy, SPA fallback, HTTPS, CSP).
cp deploy/panel.htaccess apps/adminpanel/dist/.htaccess

mkdir -p "$OUT"
umask 077
{
  # A tracked file deleted in the working tree (local builds) is left out.
  git ls-files --cached --others --exclude-standard | while IFS= read -r f; do
    [[ -e "$f" ]] && printf '%s\n' "$f"
  done
  find apps/api/dist apps/adminpanel/dist -type f
} | sort -u | tar -czf "$OUT/$TAG.tgz" -T -
cp apps/api/.env "$OUT/api.env"
cp packages/db/.env "$OUT/db.env"
cp deploy/release.sh "$OUT/release.sh"
ls -lh "$OUT/$TAG.tgz"
