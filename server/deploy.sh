#!/bin/bash
# Manual / emergency deploy from the Mac. Normally GitHub Actions deploys (push to main → staging,
# release v* → production). This runs the same server-side script with the same checks:
#   ./server/deploy.sh staging [ref]       ref defaults to HEAD; it must already be pushed to main
#   ./server/deploy.sh production <tag>    e.g. v1.2.0 (must be pushed)
# Uses your admin SSH access (the "jobsnow" host in ~/.ssh/config).
set -euo pipefail
ENV="${1:-}"; REF="${2:-HEAD}"
HOST="${JOBSNOW_SSH_HOST:-jobsnow}"
[[ "$ENV" == staging || "$ENV" == production ]] || { echo "Usage: $0 staging [ref] | production <tag>" >&2; exit 2; }
[[ "$ENV" == production && "$REF" == HEAD ]] && { echo "Production needs a release tag, e.g. $0 production v1.0.0" >&2; exit 2; }

cd "$(dirname "$0")/.."
git fetch -q --tags origin
SHA="$(git rev-parse --verify "$REF^{commit}")"
git merge-base --is-ancestor "$SHA" origin/main || { echo "$REF ($SHA) is not pushed to main on GitHub." >&2; exit 1; }

echo "== Deploying $REF ($SHA) to $ENV"
ssh "$HOST" "/usr/local/sbin/jobsnow-deploy $ENV $SHA"
