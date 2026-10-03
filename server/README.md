# jobsNow on the server: staging and production

The jobsNow tracker runs on a server you rent and control, as two separate sites:

| | **Production** | **Staging** |
|---|---|---|
| Address | https://jobs.naruadesign.com | https://staging.jobs.naruadesign.com |
| Who can open it | Anyone can view (the page has no sign-in screen, so Applied/Hide marks are read-only there) | Browser asks for a password first; hidden from search engines |
| Data | The real database | A fresh copy of production, made on every staging deploy |
| Checks | 7 AM, 1 PM and 7 PM Central (`SCAN_HOURS`), with catch-up after downtime | None |
| Email | Gmail alert after every check | Saved to a file (`data/outbox/`), never sent |
| Deployed by | Publishing a GitHub release `v…` | Every push to `main` |

Visitors to production can see which postings you marked. Development on your Mac is separate again and never
touches the server: see [Working on the code](#working-on-the-code).

## How it fits together

```
 Your Mac                     GitHub (private repo)                Your server  5.78.220.73
 ────────                     ─────────────────────                ─────────────────────────────────────────────
 git push main ─────────────▶ Actions: checks ──▶ deploy staging ─┐  deploy user: its SSH keys can ONLY run
 gh release create v1.2.0 ──▶ Actions: checks ──▶ deploy prod ────┤  jobsnow-deploy <env> <commit>
                                    ▲                              │      │ fetches that commit itself
                                    └──── read-only deploy key ────┼──────┘ (main only; prod needs a v* tag)
                                                                   ▼
                                    /srv/jobsnow/production  { code/ .env data/ }  → app "production-app"
                                    /srv/jobsnow/staging     { code/ .env data/ }  → app "staging-app"
                                    Caddy (HTTPS for both sites) ─▶ jobsnow-web network ─▶ the two apps
```

The server uses the **same scanner and company list** (`agent/`) as your Mac.

| File | What it is |
|---|---|
| `server/docker-compose.yml` | One file for both environments; Caddy runs only with production (`COMPOSE_PROFILES=proxy`) |
| `server/caddy/Caddyfile` | HTTPS and routing for both sites; staging password and noindex |
| `server/Dockerfile` | Builds the React app and the Node.js API (+ Python for the scanner) |
| `server/ops/jobsnow-deploy` | Server deploy script: fetch, verify, check out, build, start, health check |
| `server/ops/jobsnow-deploy-ssh` | What the deploy keys are allowed to run (only a commit SHA is accepted) |
| `server/ops/jobsnow-compose` | Helper for running `docker compose` against one environment |
| `server/ops/install-deploy.sh` | One-time setup of the above, the `deploy` user and the read-only GitHub key |
| `server/setup-server.sh` | One-time preparation of a new Ubuntu server: updates, Docker, firewall, key-only SSH |
| `server/deploy.sh` | Manual/emergency deploy from the Mac, through the same server script |
| `.github/workflows/ci-deploy.yml` | Checks, then the automatic deploys |
| `server/.env.example` | Settings template (real `.env` files live only on the server) |

**Cost:** about $5–8 a month for the server; GitHub Actions minutes for a private repository are within the free
monthly allowance for this project.

---

## Releasing changes

1. Work on your Mac with `./dev` (see below), commit, then push:
   ```bash
   git push
   ```
   GitHub Actions runs the checks (build, syntax, docs check, an offline check against the recorded responses,
   the production guard) and, if they pass, deploys that commit to **staging**. Watch it under the repository's
   **Actions** tab, or with `gh run watch`.
2. Look at https://staging.jobs.naruadesign.com. The browser asks for a password:
   user `jobsnow`, password from your Mac Keychain:
   ```bash
   security find-generic-password -s jobsNow-staging-site -w      # site password
   security find-generic-password -s jobsNow-staging-admin -w     # staging admin password (API only; no sign-in screen)
   ```
3. When staging looks right, release to **production**:
   ```bash
   gh release create v1.2.0 --generate-notes
   ```
   Publishing the release is the approval: only you can publish one, and the server deploys only commits on
   `main` that carry a `v…` tag. (GitHub's extra "required reviewer" button needs a paid GitHub plan for private
   repositories.)

**Roll back** production to an earlier release: `./server/deploy.sh production v1.1.0`.
**Emergency deploy** without GitHub Actions (same checks, uses your admin SSH): `./server/deploy.sh staging` or
`./server/deploy.sh production v1.2.0`.

Changes to `server/ops/` are not applied by deploys (the deploy user must not be able to change its own rules).
After changing them, re-run the installer as root (step 5 of first-time setup).

---

## Server commands

Log in with `ssh jobsnow` (root), then:

| To… | Run |
|---|---|
| See what production is doing (Ctrl+C to stop) | `jobsnow-compose production logs -f app` |
| Check now instead of waiting | `jobsnow-compose production exec app node src/cli.js scan` |
| Check only some sources | `jobsnow-compose production exec app node src/cli.js scan --only "Microsoft,TD Synnex"` |
| Last check and failing sources | `jobsnow-compose production exec app node src/cli.js status` |
| Send a test email | `jobsnow-compose production exec app node src/cli.js test-email` |
| Restart after editing `/srv/jobsnow/production/.env` | `jobsnow-compose production up -d` |
| Web server log (HTTPS problems) | `jobsnow-compose production logs caddy` |
| Same for staging | replace `production` with `staging` |
| Which version is live | `cat /srv/jobsnow/*/DEPLOYED` |
| Deploy history | `cat /srv/jobsnow/deploy.log` |

### Server layout

```
/srv/jobsnow/
  repo.git/            mirror of the GitHub repository (read-only key /root/.ssh/jobsnow_github_ro)
  production/ code/    checkout of the deployed commit (never edit; the next deploy resets it)
              .env     settings and secrets (root only)
              data/    database, backups/, outbox/
              DEPLOYED commit and tag that is live
  staging/    (same)
  deploy.log
```

### Backups

After every check production saves a copy of its database in `/srv/jobsnow/production/data/backups/`, keeping
the last 14. To download them to your Mac:
```bash
scp -r jobsnow:/srv/jobsnow/production/data/backups ~/Downloads/jobsnow-server-backups
```
Also turn on **Backups** for the server in the Hetzner console (about 20% of the server price) for a daily
snapshot of the whole server.

### Local copy on your Mac

On the Mac, everything is in `server/data/jobsnow.db`: Mac checks (`./jobsnow run`) are written straight into it,
and the local copy of the React app reads it. `./jobsnow open` opens https://jobs.naruadesign.com, refreshes the
online part of that database (runs, postings, marks), and opens the local app at http://localhost:4310. Mac checks
are labelled "checked on Mac"; they stay on the Mac and are not uploaded, and new ones appear in the local app
right away. If the online site can't be reached, the last downloaded copy is used. The local copy is read-only:
make marks on the online site, and run `./jobsnow open` again to refresh it. Stop it with `./jobsnow local-stop`.
The URL and port are `online_url` and `local_port` in `config.json`.

---

## First-time setup (a new server)

Your current server is already set up; these steps are for rebuilding it or moving to a new one.

1. **SSH key and server.** Create a key on the Mac if needed (`ssh-keygen -t ed25519`), rent an Ubuntu 24.04
   server with at least 2 GB of memory (Hetzner Cloud recommended; avoid DigitalOcean, which blocks the email
   ports), add your public key when creating it, and add a `jobsnow` entry for it to `~/.ssh/config`.
2. **DNS** (Squarespace → naruadesign.com → DNS → Custom records): two **A** records, hosts `jobs` and
   `staging.jobs`, both pointing to the server's IP. Check with `dig +short jobs.naruadesign.com`.
3. **Prepare the server** (updates, Docker, firewall, key-only SSH):
   ```bash
   scp server/setup-server.sh jobsnow: && ssh jobsnow 'bash setup-server.sh'
   ```
4. **Deploy keys.** On the Mac, create one key per environment:
   `ssh-keygen -t ed25519 -N "" -f /tmp/staging` and `-f /tmp/production`.
5. **Install the deploy setup** (creates `/srv/jobsnow`, the `deploy` user, the scripts and a read-only GitHub key):
   ```bash
   scp -r server/ops jobsnow:jobsnow-ops
   ssh jobsnow "bash jobsnow-ops/install-deploy.sh '$(cat /tmp/staging.pub)' '$(cat /tmp/production.pub)'"
   ```
   Add the printed key on GitHub as a **read-only** deploy key
   (`gh repo deploy-key add key.pub --title "jobsnow server (read-only)"`), and put GitHub's host keys in the
   server's `/root/.ssh/known_hosts` (`gh api meta --jq '.ssh_keys[]' | sed 's/^/github.com /'`).
6. **Settings.** Create `/srv/jobsnow/production/.env` and `/srv/jobsnow/staging/.env` (mode 600) from
   `server/.env.example`. Production also needs `APP_ENV=production`, `COMPOSE_PROJECT_NAME=server`,
   `COMPOSE_PROFILES=proxy`, `STAGING_DOMAIN`, `STAGING_USER` and `STAGING_PASSWORD_HASH` (single-quoted; make it
   with `docker run --rm caddy:2 caddy hash-password`). Staging needs `APP_ENV=staging`,
   `COMPOSE_PROJECT_NAME=jobsnow-staging`, its own `DOMAIN`, `ADMIN_PASSWORD` and `SESSION_SECRET`.
7. **GitHub environments** `staging` (branch `main`) and `production` (tags `v*`), each with secrets
   `DEPLOY_SSH_KEY` (that environment's private key), `DEPLOY_HOST` (server IP) and `DEPLOY_KNOWN_HOSTS`
   (`ssh-keyscan -t ed25519 <ip>`, compared with the fingerprint shown on the server). Then delete the private
   keys from `/tmp`.
8. **First deploys:** `./server/deploy.sh production v1.0.0`, then `./server/deploy.sh staging`.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| A GitHub deploy failed | Open the run in the **Actions** tab; the server's output is in the deploy step. `cat /srv/jobsnow/deploy.log` on the server. |
| Site doesn't load / certificate error | `dig +short jobs.naruadesign.com` (or `staging.jobs…`) must print the server IP. Then `jobsnow-compose production logs caddy`. |
| Staging shows 502 | Staging isn't running: `./server/deploy.sh staging`. |
| `POST /api/login` answers "Admin sign-in is off" | `ADMIN_PASSWORD` is empty in that environment's `.env`. Set it, then `jobsnow-compose <env> up -d`. (The website itself has no sign-in screen.) |
| No emails | `jobsnow-compose production exec app node src/cli.js test-email`. The password must be the 16-letter Gmail app password. "Connection timeout" means the hosting company blocks email ports; ask them to open port 587. |
| A company keeps failing | Look at `status`. Sites change their addresses; fix `agent/companies.json`, push and release. Some career sites also block requests from data centers; compare with `./jobsnow run --force --only "Company"` on the Mac. |
| Server ran out of disk | `docker system prune -af` removes old build files (data is kept). |

---

## Working on the code

Development runs entirely on your Mac with its own database, recorded job-site responses and emails saved to
files; it never contacts this server. From the jobsNow folder: `./dev setup`, `./dev snapshot`, `./dev start`.
All commands are in [server/web/README.md → Developer commands](web/README.md#developer-commands).
