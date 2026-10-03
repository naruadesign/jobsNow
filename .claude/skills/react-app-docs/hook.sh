#!/bin/bash
# PostToolUse hook for the react-app-docs skill (configured in .claude/settings.json).
# Runs after Claude edits or writes a file; acts only on files under server/web/.
#   README out of date → exit 2 with the problems on stderr (shown to Claude, which then updates the README)
#   README in sync     → adds a reminder to review behavior changes the check can't see
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node || ls /opt/homebrew/bin/node /usr/local/bin/node 2>/dev/null | head -1)"
[ -n "$NODE" ] || exit 0

FILE="$("$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write(j.tool_input?.file_path||"")}catch{}})')"
case "$FILE" in
  */server/web/node_modules/*|*/server/web/dist/*) exit 0 ;;
  */server/web/*) ;;
  *) exit 0 ;;
esac

if ! OUT="$("$NODE" "$DIR/check.mjs" 2>&1)"; then
  echo "$OUT" >&2
  exit 2
fi

case "$FILE" in */server/web/README.md) exit 0 ;; esac
MSG="React app file changed (${FILE##*/server/web/}). server/web/README.md passes the structural check; per the react-app-docs skill, review whether this change alters a feature, command or deploy step the README describes, update it if so, and self-update the skill if the check missed something."
"$NODE" -e 'process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:process.argv[1]}}))' "$MSG"
