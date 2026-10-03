# jobsNow web app (React)

The jobsNow tracker UI: a single-page React app that lists new job postings found by each check, grouped by
check, with filters and Applied/Hide marks.

- **Online:** https://jobs.naruadesign.com (served by the Node API in `server/api`)
- **Local copy on the Mac:** http://localhost:4310 (started by `./jobsnow open`)

Stack: React 19 (`react`, `react-dom`), TypeScript, Vite with `@vitejs/plugin-react`. No UI or state library;
plain CSS with design tokens.

> This README is kept in sync with the code by the `react-app-docs` Claude Code skill
> (`.claude/skills/react-app-docs/`). After changing anything in `server/web/`, run its check:
> `node .claude/skills/react-app-docs/check.mjs` (from the jobsNow folder).

---

## Features

| Feature | Where | Notes |
|---|---|---|
| Postings grouped by check | `RunSection.tsx`, `JobCard.tsx` | Newest check first. Each check shows its time window, or "web search", and "checked on Mac" for checks run on the Mac. A check with nothing new says "No new posting in this window". |
| Posting card | `JobCard.tsx` | Title links to the posting (new tab), company, Fortune 500 rank chip, location, posted time ("posted 3 h ago"), "date approx." chip for sites that give only a day, and the source. Postings from the last 24 h get an orange edge until marked. |
| Stats strip | `StatsStrip.tsx` | Last check time, new in the last 24 h, total tracked, sources answering on the last check. |
| Search filter | `App.tsx` | Filters by title, company, location or source as you type. |
| Views: Open / Applied / All | `App.tsx` | Open hides marked postings; Applied shows only Applied; All shows everything (Hidden ones dimmed). The chosen view is remembered in the browser (`localStorage` key `jn-view`). |
| Applied / Hide marks | `JobCard.tsx`, `App.tsx` | Admin only. Click again to undo. Saved on the server immediately (optimistic update; reverted with a message if saving fails). Visitors see marks as read-only chips. |
| Admin sign-in | `AdminBar.tsx` | "Admin sign in" link at the bottom. Password is checked by the server, which sets a 30-day HttpOnly cookie. Hidden when the server has no admin password (e.g. the read-only local copy). |
| Source health | `HealthPanel.tsx` | Collapsible list of every source from the last check: green answered, red failed (hover for the error). |
| Environment banner | `App.tsx`, `index.css` | On development and staging servers a banner says "Development" or "Staging: test copy, not the live jobsNow site". Production shows none. Comes from `env` in `/api/tracker`. |
| Scan times | `App.tsx`, `format.ts` | "Checked at 7 AM, 1 PM and 7 PM Central" comes from the server's `SCAN_HOURS`. |
| Auto-refresh | `App.tsx` | Reloads data every 5 minutes while the tab is visible, and when you return to the tab. |
| Light and dark theme | `index.css` | Follows the system setting (`prefers-color-scheme`). |
| Phone layout | `index.css` | Single column; cards stack below 560 px. |
| Self-hosted fonts | `main.tsx` | Bricolage Grotesque, Instrument Sans, IBM Plex Mono are bundled from `@fontsource`; nothing loads from Google. |
| Safe links | `format.ts` (`safeUrl`) | Posting links come from outside job sites, so only `http(s)` URLs are rendered as links. |

All times are shown in US Central time.

---

## How it fits together

```
Browser ── /api/* ──▶ Node API (server/api) ──▶ SQLite (server/data/jobsnow.db)
   ▲
   └── static files (server/web/dist) served by the same Node API
```

The app only talks to its own origin (`/api/...`); the server's Content-Security-Policy blocks other hosts, so
don't add CDN scripts, fonts or images. Put assets in the bundle or `public/`.

### API calls (`src/api.ts`)

| Call | Method + path | Who |
|---|---|---|
| `api.tracker()` | `GET /api/tracker` → `{ generated_at, env, scan_hours, runs, marks }` | everyone |
| `api.session()` | `GET /api/session` → `{ admin, loginEnabled }` | everyone |
| `api.login(password)` | `POST /api/login` | everyone |
| `api.logout()` | `POST /api/logout` | admin |
| `api.setMark(key, status)` | `PUT /api/marks/:key` with `{ status: "applied" \| "hidden" \| null }` | admin |

Types (`Run`, `Posting`, `SourceHealth`, `Mark`, `TrackerData`, `AppEnv`, `Session`) are in `src/api.ts` and match what
`server/api/src/db.js → listRuns()` returns.

---

## Project structure

```
server/web/
├── index.html              page shell; loads src/main.tsx
├── public/favicon.svg      copied as-is to dist/
├── src/
│   ├── main.tsx            entry: fonts, global CSS, renders <App/>
│   ├── App.tsx             data loading, refresh, view/search state, mark toggling, page layout
│   ├── api.ts              typed fetch wrapper and API types
│   ├── format.ts           Central-time labels, "posted … ago", scan-time text, safeUrl
│   ├── index.css           all styles; color/font tokens on :root, dark theme overrides
│   └── components/
│       ├── AdminBar.tsx    admin sign-in / sign-out footer
│       ├── HealthPanel.tsx source status from the latest check
│       ├── JobCard.tsx     one posting with its Applied/Hide buttons or read-only mark chip
│       ├── RunSection.tsx  one check: header and its postings
│       └── StatsStrip.tsx  the four stat tiles
├── vite.config.ts          React plugin; dev proxy /api → http://localhost:3000
├── tsconfig.json           strict TypeScript (type-check only; Vite does the build)
└── package.json
```

---

## Developer commands

Requires Node.js 22.13 or newer (`brew install node`). Development is fully offline and separate from your real
data: it uses its own database (`devenv/data/`), recorded job-site responses (`devenv/fixtures/`) and saves emails
as files. It never contacts your server. Run `./dev` from the jobsNow folder:

| Command | What it does |
|---|---|
| `./dev setup` | Install packages (first time) |
| `./dev snapshot` | Copy your Mac database (`server/data/jobsnow.db`) into `devenv/data/` |
| `./dev start` | API on http://localhost:3000 + this app on http://localhost:5173, both with hot reload. Admin password `dev-password` |
| `./dev api` / `./dev web` | Start only one of them |
| `./dev scan` | Run a check against the recorded responses (offline); `--only "Amazon,Remotive"` limits sources |
| `./dev status` | Last check and the environment's settings |
| `./dev backup` | Save a copy of the dev database in `devenv/data/backups/` |
| `./dev test-email` / `./dev outbox` | Save a test email / open the saved emails (`devenv/data/outbox/`) |
| `./dev record` | Refresh the recordings from the real job sites (the only command that goes online) |
| `./dev docker` | Run the production containers locally on http://localhost:8080 with the dev data (needs Docker Desktop) |
| `./dev reset` | Delete the dev database and outbox |

The page shows a **Development** banner so it can't be mistaken for the live site. Your personal Mac copy
(`./jobsnow open`, port 4310) keeps running separately and is never touched.

### Scripts (`server/web`)

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on http://localhost:5173 with hot reload; proxies `/api` to http://localhost:3000 (`./dev web` runs this) |
| `npm run build` | Type-checks (`tsc -b`) then builds to `dist/` |
| `npm run preview` | Serves the built `dist/` on http://localhost:4173 (also proxies `/api` to :3000) |
| `npx tsc -b` | Type-check only |

---

## Deploy

The app is built inside Docker on the server (the Dockerfile's first stage runs `npm ci && npm run build`, and the
Node API serves the result); you never upload `dist/`.

| Step | Command | Result |
|---|---|---|
| Push to `main` | `git push` | GitHub Actions checks (type-check + build, docs check, offline check) and deploys to **staging**: https://staging.jobs.naruadesign.com (password-protected, copy of production data, "Staging" banner) |
| Release | `gh release create v1.2.0 --generate-notes` | Same checks, then deploys to **production**: https://jobs.naruadesign.com |
| Manual / rollback | `./server/deploy.sh staging` or `./server/deploy.sh production v1.1.0` | Same server-side checks, run from your Mac |

Details and server commands: [server/README.md](../README.md).

**Local copy on the Mac:** http://localhost:4310 (started by `./jobsnow open`)

Stack: React 19 (`react`, `react-dom`), TypeScript, Vite with `@vitejs/plugin-react`. No UI or state library;
plain CSS with design tokens.

> This README is kept in sync with the code by the `react-app-docs` Claude Code skill
> (`.claude/skills/react-app-docs/`). After changing anything in `server/web/`, run its check:
> `node .claude/skills/react-app-docs/check.mjs` (from the jobsNow folder).

---

## Features

| Feature | Where | Notes |
|---|---|---|
| Postings grouped by check | `RunSection.tsx`, `JobCard.tsx` | Newest check first. Each check shows its time window, or "web search", and "checked on Mac" for checks run on the Mac. A check with nothing new says "No new posting in this window". |
| Posting card | `JobCard.tsx` | Title links to the posting (new tab), company, Fortune 500 rank chip, location, posted time ("posted 3 h ago"), "date approx." chip for sites that give only a day, and the source. Postings from the last 24 h get an orange edge until marked. |
| Stats strip | `StatsStrip.tsx` | Last check time, new in the last 24 h, total tracked, sources answering on the last check. |
| Search filter | `App.tsx` | Filters by title, company, location or source as you type. |
| Views: Open / Applied / All | `App.tsx` | Open hides marked postings; Applied shows only Applied; All shows everything (Hidden ones dimmed). The chosen view is remembered in the browser (`localStorage` key `jn-view`). |
| Applied / Hide marks | `JobCard.tsx`, `App.tsx` | Admin only. Click again to undo. Saved on the server immediately (optimistic update; reverted with a message if saving fails). Visitors see marks as read-only chips. |
| Admin sign-in | `AdminBar.tsx` | "Admin sign in" link at the bottom. Password is checked by the server, which sets a 30-day HttpOnly cookie. Hidden when the server has no admin password (e.g. the read-only local copy). |
| Source health | `HealthPanel.tsx` | Collapsible list of every source from the last check: green answered, red failed (hover for the error). |
| Environment banner | `App.tsx`, `index.css` | On development and staging servers a banner says "Development" or "Staging: test copy, not the live jobsNow site". Production shows none. Comes from `env` in `/api/tracker`. |
| Scan times | `App.tsx`, `format.ts` | "Checked at 7 AM, 1 PM and 7 PM Central" comes from the server's `SCAN_HOURS`. |
| Auto-refresh | `App.tsx` | Reloads data every 5 minutes while the tab is visible, and when you return to the tab. |
| Light and dark theme | `index.css` | Follows the system setting (`prefers-color-scheme`). |
| Phone layout | `index.css` | Single column; cards stack below 560 px. |
| Self-hosted fonts | `main.tsx` | Bricolage Grotesque, Instrument Sans, IBM Plex Mono are bundled from `@fontsource`; nothing loads from Google. |
| Safe links | `format.ts` (`safeUrl`) | Posting links come from outside job sites, so only `http(s)` URLs are rendered as links. |

All times are shown in US Central time.

---

## How it fits together

```
Browser ── /api/* ──▶ Node API (server/api) ──▶ SQLite (server/data/jobsnow.db)
   ▲
   └── static files (server/web/dist) served by the same Node API
```

The app only talks to its own origin (`/api/...`); the server's Content-Security-Policy blocks other hosts, so
don't add CDN scripts, fonts or images. Put assets in the bundle or `public/`.

### API calls (`src/api.ts`)

| Call | Method + path | Who |
|---|---|---|
| `api.tracker()` | `GET /api/tracker` → `{ generated_at, env, scan_hours, runs, marks }` | everyone |
| `api.session()` | `GET /api/session` → `{ admin, loginEnabled }` | everyone |
| `api.login(password)` | `POST /api/login` | everyone |
| `api.logout()` | `POST /api/logout` | admin |
| `api.setMark(key, status)` | `PUT /api/marks/:key` with `{ status: "applied" \| "hidden" \| null }` | admin |

Types (`Run`, `Posting`, `SourceHealth`, `Mark`, `TrackerData`, `AppEnv`, `Session`) are in `src/api.ts` and match what
`server/api/src/db.js → listRuns()` returns.

---

## Project structure

```
server/web/
├── index.html              page shell; loads src/main.tsx
├── public/favicon.svg      copied as-is to dist/
├── src/
│   ├── main.tsx            entry: fonts, global CSS, renders <App/>
│   ├── App.tsx             data loading, refresh, view/search state, mark toggling, page layout
│   ├── api.ts              typed fetch wrapper and API types
│   ├── format.ts           Central-time labels, "posted … ago", scan-time text, safeUrl
│   ├── index.css           all styles; color/font tokens on :root, dark theme overrides
│   └── components/
│       ├── AdminBar.tsx    admin sign-in / sign-out footer
│       ├── HealthPanel.tsx source status from the latest check
│       ├── JobCard.tsx     one posting with its Applied/Hide buttons or read-only mark chip
│       ├── RunSection.tsx  one check: header and its postings
│       └── StatsStrip.tsx  the four stat tiles
├── vite.config.ts          React plugin; dev proxy /api → http://localhost:3000
├── tsconfig.json           strict TypeScript (type-check only; Vite does the build)
└── package.json
```

---

## Developer commands

Requires Node.js 22.13 or newer (`brew install node`). Development is fully offline and separate from your real
data: it uses its own database (`devenv/data/`), recorded job-site responses (`devenv/fixtures/`) and saves emails
as files. It never contacts your server. Run `./dev` from the jobsNow folder:

| Command | What it does |
|---|---|
| `./dev setup` | Install packages (first time) |
| `./dev snapshot` | Copy your Mac database (`server/data/jobsnow.db`) into `devenv/data/` |
| `./dev start` | API on http://localhost:3000 + this app on http://localhost:5173, both with hot reload. Admin password `dev-password` |
| `./dev api` / `./dev web` | Start only one of them |
| `./dev scan` | Run a check against the recorded responses (offline); `--only "Amazon,Remotive"` limits sources |
| `./dev status` | Last check and the environment's settings |
| `./dev backup` | Save a copy of the dev database in `devenv/data/backups/` |
| `./dev test-email` / `./dev outbox` | Save a test email / open the saved emails (`devenv/data/outbox/`) |
| `./dev record` | Refresh the recordings from the real job sites (the only command that goes online) |
| `./dev docker` | Run the production containers locally on http://localhost:8080 with the dev data (needs Docker Desktop) |
| `./dev reset` | Delete the dev database and outbox |

The page shows a **Development** banner so it can't be mistaken for the live site. Your personal Mac copy
(`./jobsnow open`, port 4310) keeps running separately and is never touched.

### Scripts (`server/web`)

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on http://localhost:5173 with hot reload; proxies `/api` to http://localhost:3000 (`./dev web` runs this) |
| `npm run build` | Type-checks (`tsc -b`) then builds to `dist/` |
| `npm run preview` | Serves the built `dist/` on http://localhost:4173 (also proxies `/api` to :3000) |
| `npx tsc -b` | Type-check only |

---

## Deploy

The app is built inside Docker on the server; you never upload `dist/`.

```bash
./server/deploy.sh          # from the jobsNow folder
```
This copies `server/` (without `node_modules`, `dist`, `data`) to the server and runs
`docker compose up -d --build`. The Dockerfile's first stage runs `npm ci && npm run build` here, and the Node API
serves the result. Check it at https://jobs.naruadesign.com. See [server/README.md](../README.md) for server setup.

**Local copy on the Mac:** `./jobsnow open` rebuilds `dist/` automatically whenever a file in `src/`, `index.html`
or `package.json` is newer than the last build, then restarts the local app.

---

## Conventions

- **Styles:** add classes to `src/index.css`; use the tokens (`--bg`, `--surface`, `--ink`, `--muted`, `--line`,
  `--accent`, `--fresh`, `--ok`, `--bad`, and the `-soft` variants) so light and dark themes both work. Don't add
  `<style>` tags or external stylesheets (the CSP allows only same-origin stylesheets).
- **Data shape:** change `src/api.ts` types together with `server/api/src/db.js` and `app.js`.
- **Accessibility:** buttons that toggle use `aria-pressed`; keep visible focus styles (`:focus-visible`).
- **Docs:** update this README in the same change (the `react-app-docs` skill does this and its check script
  verifies it).
