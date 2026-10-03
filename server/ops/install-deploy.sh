#!/bin/bash
# One-time (re-runnable) setup for GitHub Actions deploys. Run ON THE SERVER as root, from a checkout of the repo:
#   bash server/ops/install-deploy.sh "<staging public key>" "<production public key>"
# Creates /srv/jobsnow/{repo.git,staging,production}, a "deploy" user whose SSH keys can only run
# `jobsnow-deploy <its environment> <commit>`, the root-owned deploy scripts, and the server's read-only GitHub key.
# Re-run it after changing anything in server/ops/ (deploys never update these scripts themselves).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
STAGING_KEY="${1:?staging public key}"; PRODUCTION_KEY="${2:?production public key}"
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "== Folders"
install -d -m 755 /srv/jobsnow /srv/jobsnow/staging /srv/jobsnow/production
install -d -m 755 -o 1000 -g 1000 /srv/jobsnow/staging/data /srv/jobsnow/production/data
apt-get install -yq git >/dev/null

echo "== Deploy scripts (root-owned; the deploy user cannot change them)"
install -m 755 -o root -g root "$HERE/jobsnow-deploy" /usr/local/sbin/jobsnow-deploy
install -m 755 -o root -g root "$HERE/jobsnow-deploy-ssh" /usr/local/sbin/jobsnow-deploy-ssh
install -m 755 -o root -g root "$HERE/jobsnow-compose" /usr/local/sbin/jobsnow-compose

echo "== deploy user (no password, no docker group)"
# UID 1500: must differ from 1000, the app container user that owns the data folders
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash --uid 1500 --user-group deploy
passwd -l deploy >/dev/null
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
cat > /home/deploy/.ssh/authorized_keys <<EOF
restrict,command="/usr/local/sbin/jobsnow-deploy-ssh staging" $STAGING_KEY
restrict,command="/usr/local/sbin/jobsnow-deploy-ssh production" $PRODUCTION_KEY
EOF
chown deploy:deploy /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys

cat > /etc/sudoers.d/jobsnow-deploy <<'EOF'
# The deploy user may run only the deploy script, only for these two environments.
deploy ALL=(root) NOPASSWD: /usr/local/sbin/jobsnow-deploy staging *, /usr/local/sbin/jobsnow-deploy production *
EOF
chmod 440 /etc/sudoers.d/jobsnow-deploy
visudo -cf /etc/sudoers.d/jobsnow-deploy >/dev/null

echo "== Read-only GitHub key for the server"
if [ ! -f /root/.ssh/jobsnow_github_ro ]; then
  ssh-keygen -q -t ed25519 -N "" -C "jobsnow-server-readonly" -f /root/.ssh/jobsnow_github_ro
fi
echo "Add this as a READ-ONLY deploy key on the GitHub repository (Settings > Deploy keys):"
cat /root/.ssh/jobsnow_github_ro.pub

echo "Done."
