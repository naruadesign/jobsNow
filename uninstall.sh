#!/bin/bash
# Removes the jobsNow scheduler. Your data and code in this folder are kept.
set -u
UID_NUM="$(id -u)"
for name in com.jobsnow.agent com.jobsnow.login; do
  launchctl bootout "gui/$UID_NUM/$name" 2>/dev/null && echo "Stopped $name" || echo "$name was not loaded"
  rm -f "$HOME/Library/LaunchAgents/$name.plist"
done
echo "Scheduler removed. To also delete logs: rm -rf ~/Library/Logs/jobsNow"
