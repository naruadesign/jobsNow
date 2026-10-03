#!/bin/bash
# jobsNow installer: sets up the macOS scheduler (launchd) for this folder.
# Usage:  cd /Users/hawckins/Documents/production/jobsNow && ./install.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
LOGDIR="$HOME/Library/Logs/jobsNow"
AGENTS="$HOME/Library/LaunchAgents"
UID_NUM="$(id -u)"

say() { printf "\n\033[1m%s\033[0m\n" "$*"; }

# 1. Find a working Python 3 (Homebrew first, then Apple's).
PY=""
for c in /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  if [ -x "$c" ] && "$c" -c 'import sys; assert sys.version_info >= (3, 8)' 2>/dev/null; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  say "Python 3 not found."
  echo "Install Apple's command line tools (includes Python 3), then run ./install.sh again:"
  echo "    xcode-select --install"
  exit 1
fi
REAL_PY="$("$PY" -c 'import sys, os; print(os.path.realpath(sys.executable))')"
say "Using Python: $PY  ($("$PY" --version))"

# 2. Check HTTPS works from this Python (python.org installs need certificates).
if ! "$PY" -c 'import ssl, urllib.request; urllib.request.urlopen("https://www.amazon.jobs", timeout=15, context=ssl.create_default_context())' 2>/dev/null; then
  if "$PY" -c 'import certifi' 2>/dev/null; then
    echo "HTTPS check: using certifi certificates."
  else
    say "HTTPS check failed from this Python."
    echo "If you installed Python from python.org, run its 'Install Certificates.command'"
    echo "(Applications > Python 3.x), or:  $PY -m pip install --user certifi"
    echo "Continuing install; runs will report the failed sources in the log."
  fi
fi

# 3. Node.js: history is stored in server/data/jobsnow.db through the jobsNow app's code.
if ! command -v node >/dev/null && [ ! -x /opt/homebrew/bin/node ] && [ ! -x /usr/local/bin/node ]; then
  say "Node.js not found."
  echo "Install it, then run ./install.sh again:"
  echo "    brew install node"
  exit 1
fi

# 4. Folders and default config.
mkdir -p "$LOGDIR" "$AGENTS" "$ROOT/server/data"
[ -f "$ROOT/config.json" ] || cat > "$ROOT/config.json" <<'JSON'
{
 "notify": true,
 "email": {"enabled": false, "to": "", "from": ""},
 "max_catchup_days": 7,
 "keep_runs": 400
}
JSON

# 5. Write and load the two launchd jobs.
for name in com.jobsnow.agent com.jobsnow.login; do
  sed -e "s#__PYTHON__#$PY#g" -e "s#__ROOT__#$ROOT#g" -e "s#__LOGDIR__#$LOGDIR#g" \
      "$ROOT/launchd/$name.plist.template" > "$AGENTS/$name.plist"
  plutil -lint "$AGENTS/$name.plist" >/dev/null
  launchctl bootout "gui/$UID_NUM/$name" 2>/dev/null || true
done
LOG="$LOGDIR/jobsnow.log"; touch "$LOG"
SIZE=$(stat -f%z "$LOG" 2>/dev/null || stat -c%s "$LOG")
newlog() { tail -c +$((SIZE+1)) "$LOG"; }
# Load the schedule first; the login job runs immediately on load and does the first scan.
launchctl bootstrap "gui/$UID_NUM" "$AGENTS/com.jobsnow.agent.plist"
launchctl bootstrap "gui/$UID_NUM" "$AGENTS/com.jobsnow.login.plist"
say "Scheduler installed: 7:00 AM and 7:00 PM daily, catch-up on wake and at login."

# 6. Watch the first run for macOS folder-permission problems.
say "First scan started in the background. Checking it can read this folder…"
for _ in $(seq 1 20); do
  sleep 2
  if newlog | grep -qE "Operation not permitted|PERMISSION ERROR"; then
    say "macOS blocked the background job from this folder (it is inside Documents)."
    echo "Fix (one time):"
    echo "  1. Open System Settings > Privacy & Security > Full Disk Access"
    echo "  2. Click +, press Cmd+Shift+G, paste this path, and add it:"
    echo "       $REAL_PY"
    echo "  3. Turn it on, then run:  ./install.sh   (again)"
    echo "Or move the jobsNow folder out of Documents (for example to ~/jobsNow) and run ./install.sh there."
    exit 2
  fi
  if newlog | grep -qE "run: window from|skip: last successful"; then
    echo "Permissions OK. If a scan started, it takes 2–5 minutes and ends with a notification."
    break
  fi
done
echo
echo "Useful commands (from this folder):"
echo "  ./jobsnow status          # last run, scheduler state"
echo "  ./jobsnow run --force     # scan now"
echo "  ./jobsnow open            # open the jobs app (online + local copy)"
echo "  tail -f $LOGDIR/jobsnow.log"
