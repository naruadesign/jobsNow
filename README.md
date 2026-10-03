# jobsNow

A job-alert agent that runs entirely on your Mac. Twice a day (7:00 AM and 7:00 PM) it finds new US postings with
titles matching **Frontend, UI, UX, React, Node, Design Technologist or Creative Technologist** (all seniority levels
except junior and intern, full-time or contract). It sends a Mac notification, and an email if you turn that on.
Postings are viewed in the jobsNow React app (`./jobsnow open`): online at https://jobs.naruadesign.com, and as a
local copy on this Mac that also includes the checks run on the Mac.

- **Mac asleep at 7:00?** macOS runs the scan as soon as the Mac wakes.
- **Mac shut down?** A check at login runs the scan if the last one is more than 11 hours old.
- **Gaps are covered:** each scan looks back to the last successful scan (at least 24 hours, up to 7 days), so
  nothing posted while the Mac was off is missed.
- **No repeats:** a posting is never alerted twice.
- **No Claude usage:** the scanner is plain Python and does not need the Claude app.

> **Online version:** the jobs app runs on your own server at https://jobs.naruadesign.com (production) and
> https://staging.jobs.naruadesign.com (staging), with the same scanner, server-side checks at 7 AM / 1 PM / 7 PM
> and Gmail alerts. Releases go through GitHub: see [server/README.md](server/README.md).
> **Development** happens offline on the Mac with `./dev` (its own database, recorded checks, emails saved to
> files): see [server/web/README.md](server/web/README.md#developer-commands).

---

## 1. Install (one time)

Open **Terminal** and run:

```bash
cd /Users/hawckins/Documents/production/jobsNow
./install.sh
```

The installer:
1. finds Python 3 (Homebrew or Apple's; if neither is present it tells you to run `xcode-select --install`)
2. checks HTTPS works from that Python
3. checks Node.js is installed (`brew install node`) and creates `config.json` (settings) and `server/data/` (history)
4. installs two background jobs in `~/Library/LaunchAgents/`:
   - `com.jobsnow.agent`: 7:00 AM and 7:00 PM, run on wake if missed
   - `com.jobsnow.login`: at login, runs if the last scan is more than 11 hours old
5. starts the first scan and checks that macOS lets it read this folder.

### Allow the scheduler into Documents (if the installer asks)
macOS blocks background jobs from the Documents folder until you allow it. If the installer prints
"macOS blocked the background job", do this once:

1. **System Settings → Privacy & Security → Full Disk Access**
2. Click **+**, press **Cmd+Shift+G**, paste the Python path the installer printed, and click **Open**
3. Make sure its switch is on, then run `./install.sh` again.

Alternatively, move the folder out of Documents (for example `mv ~/Documents/production/jobsNow ~/jobsNow`) and
run `./install.sh` from the new location.

### Turn on email alerts (optional)
Email goes through your Gmail account using a Gmail **app password** (not your normal password).
1. Turn on 2-Step Verification for the Google account, then create an app password at
   https://myaccount.google.com/apppasswords (name it "jobsNow").
2. Run:
   ```bash
   ./jobsnow email-setup
   ```
   Enter your Gmail address and the 16-character app password. The password is stored in your macOS login
   Keychain (service `jobsNow-gmail`), never in a file. A test email is sent right away.

### Clickable notifications (optional)
Standard notifications can't open a link. If you install `terminal-notifier`, clicking a jobsNow notification opens
the jobs app (the local copy if it is running, otherwise the online one):
```bash
brew install terminal-notifier
```

---

## 2. Everyday commands

Run these from the jobsNow folder (`cd /Users/hawckins/Documents/production/jobsNow`). `./jobsnow` is a shortcut for
`python3 agent/jobsnow.py`.

| What | Command |
|---|---|
| Scan now (ignores the schedule) | `./jobsnow run --force` |
| Scan only if the last scan is older than N hours | `./jobsnow run --if-due 11` |
| Test a few sources (doesn't move the time window) | `./jobsnow run --force --only "Nvidia,Amazon,The Muse"` |
| Last run, scheduler state, file locations | `./jobsnow status` |
| Print recent postings with links | `./jobsnow list --runs 4` |
| Open the online app, plus the local copy (online data + Mac checks) | `./jobsnow open` |
| Open only the online app | `./jobsnow open --online-only` |
| Stop the local copy | `./jobsnow local-stop` |
| Test the notification | `./jobsnow test-notify` |
| Set up / test email | `./jobsnow email-setup` · `./jobsnow test-email` |
| Watch the log live | `tail -f ~/Library/Logs/jobsNow/jobsnow.log` |
| Run only the scanner, output to a file | `python3 agent/scan.py --companies agent/companies.json --out results.json --hours 24` |

### Control the scheduler (launchd)

```bash
# Is it loaded? (shows the next run time and the last exit code)
launchctl print gui/$(id -u)/com.jobsnow.agent | grep -E "state|last exit|runs"

# Run the scheduled job right now, exactly as the scheduler would
launchctl kickstart -k gui/$(id -u)/com.jobsnow.agent

# Pause (stop scheduled runs until you load it again)
launchctl bootout gui/$(id -u)/com.jobsnow.agent
launchctl bootout gui/$(id -u)/com.jobsnow.login

# Resume
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.jobsnow.agent.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.jobsnow.login.plist

# Remove completely (keeps your data and code)
./uninstall.sh
```

### Change the times
Edit the hours in `launchd/com.jobsnow.agent.plist.template` (`<integer>7</integer>` and `<integer>19</integer>`), then
run `./install.sh` again.

### Wake the Mac for the 7:00 runs (optional)
By default a sleeping Mac runs the scan when you wake it. To have it wake itself a few minutes before each run (it must
be plugged in for a laptop):
```bash
sudo pmset repeat wakeorpoweron MTWRFSU 06:58:00     # one daily wake; pmset supports one repeating event
pmset -g sched                                       # check
sudo pmset repeat cancel                             # undo
```

---

## 3. What it searches

**59 of the 2026 Fortune 500 top 100, through each company's own job system** (`agent/companies.json`):
Workday career sites (Walmart, CVS Health, McKesson, Cencora, Cigna, Cardinal Health, Nvidia, Elevance, Centene,
Bank of America, Chevron, GM, Citi, Home Depot, Fannie Mae, Verizon, Marathon Petroleum, Humana, AT&T, Comcast,
Wells Fargo, Morgan Stanley, Dell, Target, Disney, J&J, Boeing, RTX, FedEx, Lowe's, Sysco, Capital One, Allstate,
Caterpillar, Eli Lilly, Merck, Nationwide, Broadcom, Pfizer, TD Synnex, Prudential, TJX, Cisco, HP, Tyson, Intel,
Ingram Micro, GDIT, USAA, TIAA, Travelers, BMS, Coca-Cola, Nike, MassMutual), plus Amazon (amazon.jobs),
Microsoft (Eightfold), and JPMorgan Chase and Oracle (Oracle Recruiting Cloud).

**Job boards with public feeds:** The Muse, Remotive, RemoteOK, Himalayas.

**Not covered by the script:** LinkedIn, Indeed, Glassdoor, Dice, Built In and Wellfound block scripts. The other 41
top-100 companies (Apple, Google, Meta, Tesla, IBM, UnitedHealth, Goldman Sachs, American Express, State Farm…;
listed under `web_search_companies`) don't publish a readable feed. To cover these, add the optional Claude
add-on in section 5.

**Add or remove a company:** edit `agent/companies.json`. For a Workday company, take its careers URL
`https://TENANT.wdN.myworkdayjobs.com/SITE` and add
`{"rank": 0, "name": "...", "ats": "workday", "tenant": "TENANT", "instance": "wdN", "site": "SITE"}`.
Add `"enabled": false` to skip one without deleting it.

### Title rules
- **Included:** front end, front-end, frontend, UI, UX, UI/UX, user interface, user experience, React, React.js, React Native,
  Node, Node.js, design technologist, creative technologist.
- **Excluded:** intern(ship), co-op, apprentice, junior, jr., entry level, new grad, graduate, campus, early career,
  student, and "Engineer I", "Developer I" or "Designer I".

The rules are `TITLE_RE` and `EXCLUDE_RE` at the top of `agent/scan.py`.

### Posting dates
- **Exact times:** Microsoft, The Muse, Remotive, RemoteOK and Himalayas.
- **Day only:** Workday, Amazon and Oracle sites. These are marked **date approx.** in the app.

---

## 4. Files

| Path | What it is |
|---|---|
| `install.sh` / `uninstall.sh` | Set up / remove the macOS scheduler |
| `jobsnow` | Command shortcut |
| `agent/jobsnow.py` | Runner: schedule checks, catch-up window, history, local app, notifications, email |
| `agent/scan.py` | Scanner: fetches the feeds, applies title, US and date rules |
| `agent/companies.json` | Company list and feed details |
| `agent/RUN.md` | Instructions for the optional Claude web-search add-on |
| `launchd/*.plist.template` | Scheduler definitions (installed into `~/Library/LaunchAgents/`) |
| `config.json` | Settings: `notify`, `email`, `max_catchup_days`, `keep_runs`, `online_url`, `local_port` |
| `server/data/jobsnow.db` | All history in one SQLite database, the same one the jobsNow app uses: every Mac check and its postings, postings already alerted (kept 45 days), last successful check (drives the catch-up window), plus a copy of the online app's data. The server keeps its own `server/data/jobsnow.db` |
| `server/data/backups/` | Database backups; `mac-json-*` holds the old `data/*.json` files from before the database |
| `server/` | The jobsNow React app and its server (see [server/README.md](server/README.md)) |
| `~/Library/Logs/jobsNow/jobsnow.log` | Log of every run |

---

## 5. Optional: LinkedIn, Indeed and the other 41 companies with Claude
This part needs Claude's web search, so it uses your Claude plan's allowance. It only runs while the Claude desktop app
is open, and the app runs one catch-up after sleep.
1. Claude desktop app → **Code** tab → **Routines** → **New routine** → **Local**.
2. Folder: this jobsNow folder. Instructions: everything below the line in `agent/RUN.md`.
3. Schedule: 7:10 AM and 7:10 PM daily.
4. Click **Run now** once and choose "always allow" for the Bash and web search prompts.

Each run writes what it finds to `web.json` and calls `./jobsnow add-web web.json`. That command removes
duplicates, adds the new postings to the Mac's history (shown in the local app) and alerts you the same way as the scanner.

---

## 6. Troubleshooting
| Symptom | Fix |
|---|---|
| No notification at 7:00 | `./jobsnow status`; check `tail -50 ~/Library/Logs/jobsNow/jobsnow.log`. A sleeping Mac runs the scan on wake. |
| Log says `Operation not permitted` | See "Allow the scheduler into Documents" above. |
| Notification never appears | System Settings → Notifications → **Script Editor** (or terminal-notifier) → Allow. Run `./jobsnow test-notify`. |
| A source keeps failing | That company changed its careers site. `./jobsnow run --force --only "Name"` to retest; update or disable it in `companies.json`. |
| `CERTIFICATE_VERIFY_FAILED` | python.org Python: run "Install Certificates.command" in Applications/Python 3.x, or `python3 -m pip install --user certifi`. |
| Email fails | Re-run `./jobsnow email-setup`; it must be an app password, and 2-Step Verification must be on. |
