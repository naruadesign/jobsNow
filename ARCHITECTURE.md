# jobsNow architecture

How this repository is put together: every folder and file, what runs where, what calls what, and how data and
code move between your Mac, GitHub and the server. For day-to-day instructions see `README.md` (Mac tool),
`server/README.md` (staging/production) and `server/web/README.md` (React app and `./dev`).

Contents
1. [What jobsNow is](#1-what-jobsnow-is)
2. [The big picture](#2-the-big-picture)
3. [Every folder and file](#3-every-folder-and-file)
4. [Execution flows: what calls what](#4-execution-flows-what-calls-what)
5. [Data: database, files and formats](#5-data-database-files-and-formats)
6. [Configuration reference](#6-configuration-reference)
7. [Runtime map: processes, ports, files](#7-runtime-map-processes-ports-files)
8. [External services contacted](#8-external-services-contacted)
9. [Security boundaries](#9-security-boundaries)
10. [Known gaps and caveats](#10-known-gaps-and-caveats)

---

## 1. What jobsNow is

jobsNow finds new **US job postings from roughly the last 24 hours** whose titles match Frontend / Front End /
UI / UX / React / Node / Design Technologist / Creative Technologist (excluding intern, junior, entry-level and
similar). It checks 63 sources: the career sites of 59 companies (55 Workday, 2 Oracle HCM, Amazon's own site,
Microsoft's Eightfold site) plus 4 job boards (The Muse, Remotive, RemoteOK, Himalayas). New postings are stored,
shown in a React web app, and announced by email (and, on the Mac, a notification).

The same scanner code runs in four places:

| Runtime | Where | Who starts checks | Database | Purpose |
|---|---|---|---|---|
| **Production** | Server, https://jobs.naruadesign.com | Built-in scheduler, 7 AM / 1 PM / 7 PM Central | `/srv/jobsnow/production/data/jobsnow.db` | The real, public tracker |
| **Staging** | Server, https://staging.jobs.naruadesign.com | Nobody (no checks) | `/srv/jobsnow/staging/data/jobsnow.db`, a copy of production made on each deploy | Try a release before production |
| **Mac personal tool** | Your Mac, local app at http://localhost:4310 | launchd (7 AM / 7 PM) or `./jobsnow run` | `server/data/jobsnow.db` | Your own checks + offline copy of production |
| **Local development** | Your Mac, http://localhost:5173 | `./dev scan` (recorded responses, offline) | `devenv/data/jobsnow.db` | Change the code safely |

---

## 2. The big picture

```
                                   ┌──────────────────────────── GitHub: naruadesign/jobsNow (private) ───────────────┐
  YOUR MAC                         │  main branch, v* tags                                                             │
  ────────                         │  Actions (.github/workflows/ci-deploy.yml):                                       │
  git push ───────────────────────▶│    check job ──▶ deploy-staging (push to main)   ──┐  ssh deploy@server <sha>     │
  gh release create v1.x.y ───────▶│    check job ──▶ deploy-production (release v*)  ──┤  (restricted key per env)    │
                                   └────────────────────────────────────────────────────┼─────────────────────────────┘
  ./jobsnow (Python)                                                                     │        ▲ read-only deploy key
   ├─ launchd 7 AM/7 PM ─▶ jobsnow.py run ─▶ scan.py ─▶ job sites                        ▼        │ (git fetch)
   │                          └─▶ node cli.js ─▶ server/data/jobsnow.db     SERVER 5.78.220.73 (Ubuntu + Docker)
   ├─ ./jobsnow open ─▶ download https://jobs…/api/tracker ─┐               ──────────────────────────────────────
   │                    into the same DB, start local app ◀─┘                 jobsnow-deploy-ssh ─▶ sudo jobsnow-deploy
   │                    (node index.js :4310) and open browser                   ├─ /srv/jobsnow/repo.git (mirror)
   └─ email via Gmail (Keychain password), notifications                         ├─ production/{code,.env,data}
                                                                                 └─ staging/{code,.env,data}
  ./dev (bash)  ── offline ──▶ devenv/data, devenv/fixtures,                   docker compose:
   node API :3000 + Vite :5173; ./dev docker ─▶ local container :8080            server-app-1 (production-app) ──┐
                                                                                 jobsnow-staging-app-1 (staging-app)┤ jobsnow-web
  Browser ──https──▶ Caddy (server-caddy-1, ports 80/443) ───────────────────────▶ routes by host name ──────────┘ network
                       jobs.…  ─▶ production-app:3000      staging.jobs.… ─▶ (password) ─▶ staging-app:3000
  Each app container: Node API (Express) + built React app + scheduler ─▶ python3 scan.py ─▶ job sites ─▶ SQLite ─▶ Gmail
```

---

## 3. Every folder and file

Paths are relative to the `jobsNow` folder. "Tracked" = in git. Files marked *(not in git)* exist only locally
or on the server.

### Top level

| Path | What it is | Used by |
|---|---|---|
| `README.md` | User guide for the Mac tool (install, commands, email setup, sources, troubleshooting) | People |
| `ARCHITECTURE.md` | This document | People |
| `LICENSE` | MIT license (added by GitHub when the repo was created) | — |
| `.gitignore` | Keeps secrets, databases, `config.json`, build output and `node_modules` out of git (project rules first, then GitHub's Node template) | git |
| `jobsnow` | Bash launcher: finds a Python 3 (`/opt/homebrew`, `/usr/local`, `/usr/bin`) and `exec`s `agent/jobsnow.py` with your arguments | You, `install.sh` text |
| `install.sh` | Mac installer: finds Python, checks HTTPS from it, requires Node.js, creates `config.json` and `server/data/`, renders the two launchd templates into `~/Library/LaunchAgents/`, loads them (`launchctl bootstrap`), watches the first run's log for macOS folder-permission errors | You (once) |
| `uninstall.sh` | Unloads and deletes the two launchd jobs; keeps data and code | You |
| `config.example.json` | Template for `config.json` | People |
| `config.json` *(not in git)* | Mac tool settings (notify, email to/from, catch-up days, keep_runs, online_url, local_port) | `agent/jobsnow.py` |
| `dev` | Bash script for offline local development (`./dev setup/snapshot/start/api/web/scan/status/test-email/backup/outbox/record/docker/reset`). Exports the development environment variables, then runs the API, Vite, `cli.js` or Docker | You |
| `data/` *(gone)* | Old JSON history; migrated into `server/data/jobsnow.db` on first use and moved to `server/data/backups/mac-json-*` | — |

### `agent/`: the scanner and the Mac runner (Python, standard library only)

| File | What it is |
|---|---|
| `agent/scan.py` | **The scanner.** Shared by every runtime. Contains the title rules (`TITLE_RE`, `EXCLUDE_RE`), US-location rules (`US_RE`, `NON_US_RE`), the time window (`set_window`), the HTTP client (`http`) with live/record/replay modes, one fetch function per source type (`workday`, `amazon`, `eightfold`, `oracle_hcm`, `themuse`, `remotive`, `remoteok`, `himalayas`), `scan()` which runs all sources in 12 threads and removes duplicates, and a CLI `main()` used by the Node API |
| `agent/companies.json` | Source list: `companies` (59 entries with `rank`, `name`, `ats` and the ATS-specific fields: Workday `tenant/instance/site`, Oracle `host/site`, Eightfold `host/domain`) and `web_search_companies` (41 companies without a readable feed; **reference only, not read by any code**) |
| `agent/jobsnow.py` | **Mac runner** (`./jobsnow`). Commands: `run`, `status`, `list`, `open`, `local-stop`, `add-web`, `email-setup`, `test-notify`, `test-email`. Imports `scan.py` directly; stores history by calling `server/api/src/cli.js` with Node; sends Mac notifications and Gmail email |
| `agent/RUN.md` | Instructions for an optional Claude desktop routine that web-searches LinkedIn/Indeed/etc., writes `web.json`, and runs `./jobsnow add-web web.json` |

### `launchd/`: Mac schedule templates

| File | What it is |
|---|---|
| `com.jobsnow.agent.plist.template` | Runs `python3 agent/jobsnow.py run --if-due 1` at 7:00 and 19:00 Mac time; launchd runs a missed job once on wake |
| `com.jobsnow.login.plist.template` | `RunAtLoad`: runs `jobsnow.py run --if-due 11` at login (catch-up after shutdown) |

`install.sh` replaces `__PYTHON__`, `__ROOT__`, `__LOGDIR__` and writes them to `~/Library/LaunchAgents/`. Both
log to `~/Library/Logs/jobsNow/jobsnow.log`.

### `server/api/`: the Node.js API (Express 5, Node ≥ 22.13, built-in `node:sqlite`)

| File | Imports | What it does |
|---|---|---|
| `src/index.js` | app, config, scheduler | **Server entry point.** Starts the HTTP server on `PORT`; starts the scheduler if `SCHEDULER` is on; closes cleanly on SIGTERM/SIGINT |
| `src/config.js` | — | Reads every environment variable into `config`; `APP_ENV` (production/staging/development) chooses defaults for scheduler, `SCAN_MODE` (live/replay) and `EMAIL_TRANSPORT` (gmail/file); refuses to start production with replay or file email |
| `src/app.js` | express, auth, config, db | Builds the Express app: security headers (CSP, nosniff, frame deny), JSON body parser, the `/api` routes (§4.5), static files from the built React app with SPA fallback, error handler |
| `src/auth.js` | crypto, config | Admin sign-in: compares `ADMIN_PASSWORD` in constant time, rate-limits failures (10 per IP per 15 min), issues an HMAC-signed `jn_admin` cookie (30 days, HttpOnly, SameSite=Strict, Secure unless `COOKIE_SECURE=false`); `requireAdmin` middleware |
| `src/db.js` | node:sqlite, config | Opens `$DATA_DIR/jobsnow.db` (WAL), creates/migrates the schema (§5.1), and all data functions: state, cross-process scan lock, seen keys, insert/list/prune runs, Mac import, mirror replace, marks, `VACUUM INTO` backups |
| `src/scanner.js` | child_process, config, db, email | `runScan()`: lock, compute window, run `python3 scan.py` (`scanOnce`), retry once if every source failed (live only), store the run, prune, set state, back up, send/save the alert |
| `src/scheduler.js` | config, db, scanner | Every 30 s checks Central time; in the first 15 minutes of each `SCAN_HOURS` hour runs `runScan` once (remembered in state `last_slot`); 20 s after start runs a catch-up if the last success is older than 13 h |
| `src/email.js` | nodemailer, config | Builds the alert (same layout as the Mac email); `gmail` transport = smtp.gmail.com:587 STARTTLS with the app password; `file` transport = writes `.eml` + `.html` to `$DATA_DIR/outbox` |
| `src/cli.js` | config, db, email, scanner | Maintenance/Mac commands: `scan [--only]`, `test-email`, `status`, `backup`, `sync --url --cache`, `mac-state [--runs]`, `record-run FILE`, `import-mac FILE [--state]`; prints plain errors, exit 1 on failure |
| `package.json` | — | Deps: `express`, `nodemailer`. Scripts: `start` (production entry), `dev` (= `../../dev api`) |

### `server/web/`: the React app (React 19, TypeScript, Vite)

| File | What it is |
|---|---|
| `index.html` | Page shell (title "Naura jobsNow Tracker", `data-theme="light"` so the page starts light); loads `src/main.tsx` |
| `public/favicon.svg` | Icon, copied as-is |
| `public/narua-logo.svg` | Narua logo shown before the "jobsNow" title, copied as-is |
| `src/main.tsx` | Entry: imports the self-hosted fonts (`@fontsource…`) and `index.css`, applies the saved theme (`applyTheme(savedTheme())`), renders `<App/>` |
| `src/App.tsx` | Root component: loads `/api/tracker` and `/api/session`, refreshes every 5 min and on tab focus, holds view (Open/Applied/All, saved in `localStorage` `jn-view`) and search state, toggles marks (optimistic, reverted on failure; only reachable for an admin session), renders the environment banner and all sections |
| `src/api.ts` | Typed `fetch` wrapper (`call`), `ApiError`, types (`Run`, `Posting`, `SourceHealth`, `Mark`, `TrackerData`, `AppEnv`, `Session`) and `api.tracker/session/login/logout/setMark` |
| `src/format.ts` | Central-time labels, "posted N h ago", "Checked at 7 AM, 1 PM and 7 PM", `safeUrl` (only http/https links) |
| `src/index.css` | All styles; light color tokens on `:root`, dark ones under `[data-theme="dark"]` (the system setting is not used); phone layout |
| `src/components/StatsStrip.tsx` | Last check, new in 24 h, total, sources answering |
| `src/components/RunSection.tsx` | One check: header (time, window, "web search", "checked on Mac") + its `JobCard`s |
| `src/components/JobCard.tsx` | One posting; Applied/Hide buttons for admin, read-only chips for visitors |
| `src/components/HealthPanel.tsx` | Collapsible source status of the latest check |
| `src/components/ThemeToggle.tsx` | Light/dark button in the header; saves the choice in `localStorage` `jn-theme`; exports `savedTheme()` / `applyTheme()` |
| `src/pages/home.tsx` | Empty placeholder, not imported |
| `vite.config.ts` | React plugin; dev proxy `/api` → http://localhost:3000 |
| `tsconfig.json` | Strict TypeScript, type-check only (`tsc -b`) |
| `README.md` | Features, structure, `./dev` commands, deploy (kept in sync by the docs skill) |
| `dist/` *(not in git)* | Build output served by the API |

### `server/`: build, run and deploy

| File | What it is |
|---|---|
| `Dockerfile` | 3 stages from `node:22-bookworm-slim`: **web** (`npm ci && npm run build`), **api-deps** (`npm ci --omit=dev`), **runtime** (adds `python3`, `tini`, copies API, built web to `/app/web`, `agent/scan.py` + `companies.json` to `/app/scanner` with mode 0755, runs as user `node` (uid 1000), `/data` volume, health check `GET /api/health`, `CMD node src/index.js`). Build context is the repo root |
| `Dockerfile.dockerignore` | Sends only the files the Dockerfile copies |
| `docker-compose.yml` | One file for both server environments. `app`: image `jobsnow-app:${APP_ENV}`, settings from `${JOBSNOW_ENV_FILE}`, data `${JOBSNOW_DATA}:/data`, network alias `${APP_ENV}-app` on the external `jobsnow-web` network. `caddy` (profile `proxy`, production only): ports 80/443, mounts `./caddy`, volumes `caddy-data`/`caddy-config` (certificates) |
| `caddy/Caddyfile` | `{$DOMAIN}` → `production-app:3000`; `{$STAGING_DOMAIN}` → basic auth (`STAGING_USER`, `STAGING_PASSWORD_HASH`) + `X-Robots-Tag: noindex` → `staging-app:3000`. Automatic Let's Encrypt HTTPS for both |
| `.env.example` | Settings template (blank secrets) incl. environment keys |
| `setup-server.sh` | One-time new-server prep (root): apt upgrade, Docker (get.docker.com), ufw firewall (22, 80, 443), 1 GB swap, key-only SSH |
| `ops/install-deploy.sh` | One-time deploy setup (root): `/srv/jobsnow/*`, installs the three scripts below to `/usr/local/sbin`, creates user `deploy` (uid 1500) with the two forced-command keys, sudoers rule, read-only GitHub key `/root/.ssh/jobsnow_github_ro` |
| `ops/jobsnow-deploy` | Server deploy script (root) — §4.8 |
| `ops/jobsnow-deploy-ssh` | Forced command for the deploy keys: accepts only a 40-hex SHA, then `sudo -n jobsnow-deploy <env> <sha>` |
| `ops/jobsnow-compose` | `jobsnow-compose <env> <compose args>`: runs `docker compose` with that environment's code, `.env` and data |
| `deploy.sh` | Mac fallback: resolves a ref/tag to a SHA, checks it is on `origin/main`, then `ssh jobsnow /usr/local/sbin/jobsnow-deploy <env> <sha>` |
| `README.md` | Staging/production operations guide |
| `data/` *(not in git)* | **Mac** database folder (personal tool + local app): `jobsnow.db`, `online.json`, `local.pid`, `.mac-run.lock`, `backups/` |

### `devenv/`: offline development assets

| File | What it is |
|---|---|
| `devenv/fixtures/http/xx/<sha256>.json` | 547 recorded job-site responses (`{url, body, response}` or `{url, body, status}`), named by a SHA-256 of method + URL + body |
| `devenv/fixtures/meta.json` | When the recording was made (`recorded_at`), its window (`hours`), sources answered |
| `devenv/docker-compose.yml` | `./dev docker`: the production image with development settings on port 8080, mounting `devenv/data` and the fixtures |
| `devenv/data/` *(not in git)* | Development database, `outbox/` (saved emails), `backups/` |

### `.github/` and `.claude/`

| File | What it is |
|---|---|
| `.github/workflows/ci-deploy.yml` | GitHub Actions — §4.7 |
| `.claude/settings.json` | Claude Code project hook: after every Edit/Write runs `.claude/skills/react-app-docs/hook.sh` |
| `.claude/skills/react-app-docs/SKILL.md` | Instructions for keeping `server/web/README.md` in sync, with a self-update log |
| `.claude/skills/react-app-docs/check.mjs` | Compares the web README with the code (files, scripts, dependencies, API methods/paths/types, storage keys, ports, refresh interval, component rows, `./dev` commands). Also run in CI |
| `.claude/skills/react-app-docs/hook.sh` | Runs `check.mjs` when a file under `server/web/` changes; exit 2 with problems (fed back to Claude) or a reminder |

---

## 4. Execution flows: what calls what

### 4.1 A Mac check (`./jobsnow run`, launchd, login)

```
launchd (7:00/19:00 or login) ─or─ you: ./jobsnow run [--force] [--only …]
 └─ jobsnow (bash) ─exec─▶ python3 agent/jobsnow.py run --if-due N
     ├─ config()                       DEFAULT_CONFIG ⊕ config.json
     ├─ mac_state(cfg) ─▶ db_cli("mac-state")
     │    ├─ find_node(), local_env()  (PATH, DATA_DIR=server/data, SCHEDULER=false, EMAIL_ENABLED=false…)
     │    ├─ ensure_api()              npm ci --omit=dev in server/api if node_modules is missing
     │    ├─ migrate_old_data()        one time: node cli.js import-mac data/runs.json --state data/state.json,
     │    │                            then moves data/ to server/data/backups/mac-json-<date>
     │    └─ node server/api/src/cli.js mac-state ─▶ db.js ─▶ {mac_last_success_at, mac_last_attempt_at,
     │                                                         seen (posting keys, last 45 days), runs}
     ├─ --if-due: skip if the last success is newer than N hours
     ├─ flock server/data/.mac-run.lock    (one Mac check at a time)
     ├─ window start = max(min(last success, now−24 h), now−max_catchup_days)
     ├─ wait_for_network()             up to 2 min (Wi-Fi after wake)
     ├─ scan.scan(companies, seen, only, start)    in-process, live HTTP
     │    └─ 63 sources in 12 threads ─▶ http() ─▶ job-site APIs ─▶ filter title/US/date ─▶ dedupe
     ├─ every source failed? wait 2 min, retry once
     ├─ record_run() ─▶ writes server/data/.record-<pid>.json ─▶ node cli.js record-run
     │                   └─ db.insertRun({…, origin:"mac"}), pruneRuns(400), mac_last_attempt_at,
     │                      mac_last_success_at (only for a full run with ≥1 source answering)
     └─ alert()
          ├─ notify()  terminal-notifier (click opens local app if running, else online) or osascript
          └─ send_email() if email.enabled: smtp.gmail.com:587 STARTTLS, password from Keychain "jobsNow-gmail"
```
Because the local app (if running) reads the same database, the new check appears there immediately.

### 4.2 `./jobsnow open` (online app + local copy)

```
jobsnow.py open
 ├─ open https://jobs.naruadesign.com in the browser
 ├─ build_local(): npm ci (api, web) if missing; npm run build in server/web if any src file is newer than dist/
 ├─ stop_local(): SIGTERM the PID in server/data/local.pid (only if it is a "src/index.js" process)
 ├─ sync_local() ─▶ node cli.js sync --url https://jobs.naruadesign.com --cache server/data/online.json
 │    ├─ GET /api/tracker?limit=400  (on failure: read online.json instead)
 │    └─ db.replaceMirror(): delete runs with mirrored=1 and all marks; insert online runs whose run_at is not
 │       already in the DB (so Mac history that was imported online is not duplicated) with mirrored=1; copy marks
 ├─ spawn: node src/index.js  (PORT 4310, DATA_DIR server/data, SCHEDULER off, ADMIN_PASSWORD empty = read-only,
 │         APP_ENV unset = production defaults; log ~/Library/Logs/jobsNow/local-app.log); write local.pid
 ├─ wait for GET /api/health
 └─ open http://localhost:4310
```
`./jobsnow local-stop` runs `stop_local()`. `--online-only` stops after the first step.

### 4.3 Other Mac commands

| Command | Calls |
|---|---|
| `status` | `mac_state(runs=keep_runs)`, `launchctl print` for both jobs, `GET localhost:4310/api/health` |
| `list --runs N` | `mac_state(runs=N)`; prints oldest→newest |
| `add-web FILE` | `mac_state(runs=6)` → drops keys already seen and company+title pairs from the last 6 Mac runs → `record_run(kind "web")` → `alert()`. Called by the Claude routine in `agent/RUN.md` |
| `email-setup` | Prompts for address + 16-letter app password → `security add-generic-password -s jobsNow-gmail` → writes `config.json` → `test-email` |
| `test-notify` / `test-email` | `notify()` / `send_email()` |

### 4.4 A server check (production)

```
container start: tini ─▶ node src/index.js
 ├─ createApp().listen(3000)
 └─ startScheduler()                               (SCHEDULER on: default for APP_ENV=production)
     ├─ +20 s: catch-up if last_success_at is missing or older than 13 h
     └─ every 30 s tick(): Central hour ∈ SCAN_HOURS and minute < 15 and state last_slot ≠ "YYYY-MM-DD H"
          └─ set last_slot ─▶ runScan()                      (also: jobsnow-compose production exec app node src/cli.js scan)
              ├─ db.acquireScanLock()   state "scan_lock" row, stale after 30 min (works across processes)
              ├─ window start = max(min(last_success_at, now−24 h), now−MAX_CATCHUP_DAYS)
              ├─ scanOnce():
              │    ├─ write /tmp/jobsnow-*/seen.json  ◀─ db.seenKeys() (keys in runs of the last 45 days)
              │    └─ execFile python3 /app/scanner/scan.py --companies … --seen … --out results.json --hours H
              │         (SCAN_MODE=replay adds JOBSNOW_HTTP_MODE=replay, JOBSNOW_FIXTURES)
              │         scan.py main() ─▶ scan() ─▶ results.json {run_at, window_start, new, health}
              ├─ all sources failed and live: wait 2 min, retry once
              ├─ db.insertRun(kind "scan", origin "server"), db.pruneRuns(KEEP_RUNS)
              ├─ state last_success_at (if ≥1 source answered and not --only), last_attempt_at
              ├─ db.backup(): VACUUM INTO /data/backups/jobsnow-YYYY-MM-DD.db, keep KEEP_BACKUPS
              └─ EMAIL_ENABLED: email.sendRunAlert() ─▶ Gmail (production) or outbox file (staging/dev)
```

### 4.5 A page view (browser → API)

```
Browser ─▶ Caddy (host name) ─▶ app:3000 (Express)
  GET /            ─▶ static dist/index.html (no-cache)  ─▶ /assets/*.js|css|woff2 (immutable, 1 year)
  React: main.tsx ─▶ <App/>
    ├─ api.tracker()  GET /api/tracker[?limit]  ─▶ db.listRuns(limit ≤ KEEP_RUNS) + db.getMarks() + env + scan_hours
    ├─ api.session()  GET /api/session          ─▶ { admin: isAdmin(cookie), loginEnabled }
    ├─ <ThemeToggle/> (header)  <StatsStrip runs/> <RunSection>×N ─▶ <JobCard>×M   <HealthPanel runs/>
    ├─ (no sign-in screen: api.login/api.logout exist in api.ts but the UI never calls them; POST /api/login and
    │   /api/logout still work on the server and set/clear the jn_admin cookie)
    └─ JobCard buttons (only if admin) ─▶ App.toggleMark ─▶ api.setMark(key, status|null)
                          PUT /api/marks/:key (requireAdmin) ─▶ db.setMark()
  Also: GET /api/health ─▶ {ok, lastSuccessAt, runs}  (Docker health check, ./jobsnow open, deploy script)
  Any other /api/* ─▶ 404 JSON; any other GET ─▶ index.html (SPA fallback)
```
In development Vite (:5173) serves the React app and proxies `/api` to the API on :3000.

### 4.6 Local development (`./dev`)

`./dev` exports `APP_ENV=development`, `DATA_DIR=devenv/data`, `FIXTURES_DIR=devenv/fixtures`,
`SCANNER_DIR=agent`, `PORT=3000`, `SCHEDULER=false`, `SCAN_MODE=replay`, `EMAIL_ENABLED=true`,
`EMAIL_TRANSPORT=file`, `ADMIN_PASSWORD=dev-password`, `SESSION_SECRET=dev-only-secret`, `COOKIE_SECURE=false`,
`PYTHON=/opt/homebrew/bin/python3`, then:

| Command | Runs |
|---|---|
| `setup` | `npm ci` in `server/api` and `server/web` |
| `snapshot [db]` | Node `VACUUM INTO` from `server/data/jobsnow.db` (read-only) to `devenv/data/jobsnow.db` |
| `start` | `node --watch src/index.js` (API :3000) and `npx vite --port 5173` together; Ctrl+C stops both |
| `api` / `web` | One of them |
| `scan [--only]`, `status`, `test-email`, `backup` | `node src/cli.js …` with the dev settings (scan = §4.4 in replay mode) |
| `record` | `JOBSNOW_HTTP_MODE=record python3 agent/scan.py …`: the only dev command that contacts the job sites; rewrites `devenv/fixtures` |
| `docker` | `docker compose -f devenv/docker-compose.yml up --build` (production image, dev settings, :8080) |
| `outbox`, `reset` | Open `devenv/data/outbox`; delete `devenv/data` |

**Replay** (`scan.py`): `http()` looks up `devenv/fixtures/http/<hash>.json` instead of the network (missing →
that source fails; recorded error → same HTTP error). `main()` filters dates as of `meta.json.recorded_at`, but
labels the run with the real current time, so replays always find the same postings.

### 4.7 GitHub Actions (`.github/workflows/ci-deploy.yml`)

```
push to main / pull request / release published
 └─ check (ubuntu-latest, Node 22, Python 3.11)
     npm ci (api, web) → npm run build (tsc + vite) → node --check api/*.js → py_compile agent/*.py
     → bash -n on all scripts → check.mjs (web README) → offline scan with the fixtures (must answer ≥1 source,
       must save an .eml) → production guard must refuse SCAN_MODE=replay
 ├─ deploy-staging     if push to main;      environment "staging"    (branch rule: main)
 └─ deploy-production  if release tag v*;   environment "production" (tag rule: v*)
      writes the environment's secret DEPLOY_SSH_KEY + pinned DEPLOY_KNOWN_HOSTS, then
      ssh deploy@$DEPLOY_HOST "$GITHUB_SHA"          (the SHA is the whole "command")
```

### 4.8 Server deploy (`jobsnow-deploy`)

```
GitHub runner ─ssh─▶ deploy@server   authorized_keys: restrict,command="jobsnow-deploy-ssh <env bound to key>"
 └─ jobsnow-deploy-ssh <env>: SSH_ORIGINAL_COMMAND must be ^[0-9a-f]{40}$ ─▶ sudo -n /usr/local/sbin/jobsnow-deploy <env> <sha>
     (also reachable as root via ./server/deploy.sh from the Mac)
     1. args valid; flock /run/jobsnow-deploy.lock; /srv/jobsnow/<env>/.env has APP_ENV=<env> and required keys
     2. git: clone/update mirror /srv/jobsnow/repo.git with /root/.ssh/jobsnow_github_ro (GitHub host keys pinned)
        commit exists? on main? production: has a v* tag?
     3. worktree /srv/jobsnow/<env>/code checked out at <sha> (forced, cleaned)
     4. network jobsnow-web exists; data/ owned by uid 1000
     5. staging only: docker exec production app → VACUUM INTO /data/.staging-copy.db; stop staging app;
        move the copy to /srv/jobsnow/staging/data/jobsnow.db
     6. docker compose --env-file <env>/.env up -d --build --remove-orphans   (Dockerfile stages, §3)
        production: caddy reload
     7. wait ≤ 90 s for container health "healthy"; prune images; write <env>/DEPLOYED; log to /srv/jobsnow/deploy.log
        unhealthy → print last 40 log lines, exit 1 (the GitHub job fails)
```

### 4.9 Docs automation (Claude Code)

`Edit`/`Write` in Claude Code → `.claude/settings.json` hook → `hook.sh` → if the file is under `server/web/`:
`check.mjs` → problems → exit 2 (Claude must update `server/web/README.md` via the `react-app-docs` skill), else
a reminder to review behavior changes. The same `check.mjs` runs in CI.

---

## 5. Data: database, files and formats

### 5.1 SQLite schema (`jobsnow.db`, owned by `server/api/src/db.js`)

| Table | Columns | Notes |
|---|---|---|
| `runs` | `id`, `run_at`, `window_start`, `kind` (`scan`/`web`), `health` (JSON list), `origin` (`server`/`mac`), `mirrored` (0/1) | One row per check. `mirrored=1` only in the Mac DB, for rows downloaded from production |
| `postings` | `id`, `run_id` → runs (cascade delete), `key`, `source`, `company`, `rank`, `title`, `url`, `location`, `posted`, `approx_date` | Postings found new by that check |
| `marks` | `key` (posting key), `status` (`applied`/`hidden`), `updated_at` | Set by the admin on the website; copied to the Mac on sync |
| `state` | `k`, `v` | `last_success_at`, `last_attempt_at` (server scans), `last_slot` (scheduler), `scan_lock`, `mac_last_success_at`, `mac_last_attempt_at` (Mac checks) |

The four databases (production, staging, Mac, development) share this schema but never share a file.

### 5.2 Formats

| Thing | Shape |
|---|---|
| Posting | `{key: "<source>:<id>", source, company, rank, title, url, location, posted, approx_date}`. `approx_date` = the site gives only a day (Workday, Amazon, Oracle) |
| Health entry | `{source, ok, matches?, error?, secs}` |
| `scan.py` output (`results.json`) | `{run_at, window_start, new: [posting], health: [entry]}` |
| `/api/tracker` | `{generated_at, env, scan_hours, runs: [{id, run_at, window_start, kind, origin, health, postings}], marks: {key: status}}` |
| `record-run` input | `{run: {...} or null, success: bool, attempt_at: iso or null}` |
| Fixture | `{url, body, response}` or `{url, body, status}` |

### 5.3 How "new" is decided

1. **Window:** from the last successful check (at least 24 h back, at most 7 days). Timestamped sources must be
   after the window start; date-only sources accept any date from the window's start day, or from yesterday if
   that is earlier (Central time), and are flagged "date approx." 
2. **Rules:** title must match `TITLE_RE` and not `EXCLUDE_RE`; location must look US (or remote-US).
3. **Seen:** posting keys stored in the last 45 days are skipped.
4. **Within a check:** duplicates by (company, title, first 40 chars of location) are dropped.
5. A test check (`--only`) never moves the window.

---

## 6. Configuration reference

### 6.1 Environment variables (`server/api/src/config.js`)

| Variable | Default | Production | Staging | Development (`./dev`) | Mac local app |
|---|---|---|---|---|---|
| `APP_ENV` | production | production | staging | development | (unset) |
| `PORT` | 3000 | 3000 | 3000 | 3000 | 4310 |
| `DATA_DIR` | `server/data` | `/data` → `/srv/jobsnow/production/data` | `/data` → staging/data | `devenv/data` | `server/data` |
| `SCHEDULER` | on in production | on | off | off | off |
| `SCAN_MODE` | replay in dev, else live | live (enforced) | live | replay | live |
| `EMAIL_ENABLED` / `EMAIL_TRANSPORT` | off / gmail in production, else file | on / gmail (enforced) | on / file | on / file | off |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `EMAIL_TO` | — | set | — | — | — |
| `ADMIN_PASSWORD`, `SESSION_SECRET` | — | set | set (own) | dev-password / dev-only-secret | empty (read-only) |
| `COOKIE_SECURE` | true | true | true | false | false |
| `SCAN_HOURS` | 7,13,19 | 7,13,19 | — | — | — |
| `MAX_CATCHUP_DAYS`, `KEEP_RUNS`, `KEEP_BACKUPS` | 7, 400, 14 | | | | |
| `SCANNER_DIR`, `PYTHON`, `WEB_DIST`, `FIXTURES_DIR` | repo paths | `/app/scanner`, python3, `/app/web` | same | repo paths | repo paths |
| `DOMAIN` / `SITE_URL` | — | jobs.naruadesign.com | staging.jobs.naruadesign.com | — | — |

Compose-only keys in the server `.env` files: `COMPOSE_PROJECT_NAME` (`server` for production — keeps its
certificate volumes — and `jobsnow-staging`), `COMPOSE_PROFILES=proxy` (production runs Caddy),
`STAGING_DOMAIN`, `STAGING_USER`, `STAGING_PASSWORD_HASH` (production's Caddy protects staging). `JOBSNOW_ENV_FILE`
and `JOBSNOW_DATA` are set by `jobsnow-deploy`/`jobsnow-compose`. Scanner variables: `JOBSNOW_HTTP_MODE`
(live/record/replay) and `JOBSNOW_FIXTURES`.

### 6.2 Secrets: where they live

| Secret | Location |
|---|---|
| Gmail app password (Mac tool) | Mac Keychain `jobsNow-gmail` |
| Production admin password, session secret, Gmail app password | `/srv/jobsnow/production/.env` (root, 600) |
| Staging admin password, session secret | `/srv/jobsnow/staging/.env`; copy in Mac Keychain `jobsNow-staging-admin` |
| Staging site password | bcrypt hash in production `.env`; plain text in Mac Keychain `jobsNow-staging-site` |
| GitHub → server deploy keys | GitHub environment secrets `DEPLOY_SSH_KEY` (staging and production separately) |
| Server → GitHub read-only key | `/root/.ssh/jobsnow_github_ro` (repo deploy key, read-only) |
| Your admin SSH access | `~/.ssh/naruadesign_key`, host `jobsnow` in `~/.ssh/config` |

---

## 7. Runtime map: processes, ports, files

| What | Where | Port | Logs |
|---|---|---|---|
| Caddy `server-caddy-1` | Server | 80, 443 (TCP+UDP) | `jobsnow-compose production logs caddy` |
| Production app `server-app-1` (alias `production-app`) | Server | 3000 (internal) | `jobsnow-compose production logs app` |
| Staging app `jobsnow-staging-app-1` (alias `staging-app`) | Server | 3000 (internal) | `jobsnow-compose staging logs app` |
| Deploys | Server | — | `/srv/jobsnow/deploy.log`, GitHub Actions |
| Mac checks | Mac (launchd) | — | `~/Library/Logs/jobsNow/jobsnow.log` |
| Mac local app | Mac | 4310 | `~/Library/Logs/jobsNow/local-app.log` |
| Dev API / Vite / Docker | Mac | 3000 / 5173 / 8080 | terminal |

---

## 8. External services contacted

| Service | By | Why |
|---|---|---|
| Company career APIs (`*.myworkdayjobs.com`, `amazon.jobs`, `apply.careers.microsoft.com`, Oracle HCM hosts) and job boards (themuse.com, remotive.com, remoteok.com, himalayas.app) | `scan.py` (production, Mac, `./dev record`) | Postings |
| smtp.gmail.com:587 | Production app, Mac tool | Alerts |
| GitHub (git over SSH, Actions, API) | You, the server (read-only fetch), Actions runners | Code, CI, deploys |
| Let's Encrypt | Caddy | HTTPS certificates |
| npm registry, Docker Hub (node, caddy images), Ubuntu apt, get.docker.com | Builds, setup | Packages |
| https://jobs.naruadesign.com | `./jobsnow open` | Download production data |

Fonts are bundled; the website loads nothing from third parties (enforced by its Content-Security-Policy).

---

## 9. Security boundaries

- **Website:** anyone can read; changing marks needs the admin cookie, and the page has no sign-in screen (the
  login API remains). Security headers and a strict CSP are set by
  `app.js`; Caddy adds HSTS. Staging additionally requires a browser password and is `noindex`.
- **Deploys:** GitHub never gets a shell. Each deploy key is bound to one environment and can only send a commit
  SHA; the server fetches that commit itself (read-only), accepts only commits on `main`, and production only with
  a `v*` tag. Forwarding and PTYs are disabled (`restrict`). The `deploy` user (uid 1500) is not in the docker group
  and may only run `jobsnow-deploy` through sudo. Changes to `server/ops` need a manual re-install as root.
- **Containers** run as user `node` (uid 1000); only `/data` is writable.
- **Production guard:** `config.js` refuses production with recorded checks or file email.
- **Secrets** are never in git (`.gitignore`, blank `.env.example`); see §6.2.

---

## 10. Known gaps and caveats

- **No production approval button:** GitHub's required reviewers need a paid plan for private repositories, so
  publishing a release is the approval.
- **The production `.env` is also loaded into the app container**, so `STAGING_PASSWORD_HASH` and the Compose keys
  are visible as environment variables inside it (harmless, but not needed there).
- **Workday sites** for Walmart, Comcast, Dell and Eli Lilly have been answering 422 (maintenance); the recordings
  have no Microsoft responses (rate-limited during recording), so those sources fail in replay.
- **`web_search_companies`** in `companies.json` is not read by code; only the optional Claude routine covers them.
- **Mac launchd jobs** are currently not loaded (`./jobsnow status` shows "NOT loaded"), so Mac checks happen only
  by hand until `./install.sh` is run again.
- **Old server folder** `/root/jobsnow` (pre-migration copy) is still on the server as a backup.
- **`server/ops` scripts are not deployed by deploys** (by design); re-run `install-deploy.sh` after changing them.
