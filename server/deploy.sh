#!/bin/bash
# Copies jobsNow to your server and (re)starts it. Run on your Mac from anywhere:
#   ./server/deploy.sh root@SERVER_IP            update / start the app
#   ./server/deploy.sh root@SERVER_IP --setup    first time: prepare the server (Docker, firewall), then copy files
# The server address is remembered in server/.deploy-target, so later just run ./server/deploy.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
SETUP=0; TARGET=""
for a in "$@"; do [ "$a" = "--setup" ] && SETUP=1 || TARGET="$a"; done
TARGET="${TARGET:-$(cat "$HERE/.deploy-target" 2>/dev/null || true)}"
[ -n "$TARGET" ] || { echo "Usage: $0 root@SERVER_IP [--setup]" >&2; exit 1; }
echo "$TARGET" > "$HERE/.deploy-target"

echo "== Copying files to $TARGET:~/jobsnow"
cd "$ROOT"
# Only the scanner and the server app; never node_modules, builds or local secrets. The server's own .env is kept.
rsync -azR --delete \
  --exclude node_modules --exclude dist --exclude data/ --exclude "*.tsbuildinfo" --exclude .env --exclude .env.dev --exclude .deploy-target \
  agent/scan.py agent/companies.json server/ "$TARGET:jobsnow/"

if [ "$SETUP" = 1 ]; then
  ssh "$TARGET" "bash ~/jobsnow/server/setup-server.sh"
fi

if ! ssh "$TARGET" "test -f ~/jobsnow/server/.env"; then
  cat <<MSG

Files are on the server, but settings are missing. Create them once:
  ssh $TARGET
  cd ~/jobsnow/server && cp .env.example .env && nano .env
Then run this script again.
MSG
  exit 0
fi

echo "== Building and starting"
ssh "$TARGET" "cd ~/jobsnow/server && mkdir -p data && chown 1000:1000 data && docker compose up -d --build --remove-orphans && docker image prune -f >/dev/null && docker compose ps"
echo "Done. Logs: ssh $TARGET 'cd ~/jobsnow/server && docker compose logs -f app'"
