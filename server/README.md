# jobsNow online tracker

The tracker as a website at **https://jobs.naruadesign.com**, running on a server you rent and control.

- Anyone with the link can **view** postings. Only you can mark **Applied** or **Hide**, after signing in with
  your admin password. Note that visitors can also see which postings you marked.
- The server checks at **7 AM, 1 PM and 7 PM Central** (`SCAN_HOURS` in `.env`). If the server was down at those times, it catches up when it
  comes back (it looks back up to 7 days, so nothing is missed).
- An email goes to your Gmail after every check.
- Your Mac tool keeps working as a backup you run by hand (`./jobsnow run --force`).

## How it fits together

```
 Your Mac                               Your server (Ubuntu + Docker)
 ─────────                              ─────────────────────────────────────────────
 jobsNow/                               caddy   : web server, free automatic HTTPS
   agent/scan.py  ─┐  deploy.sh           │
   agent/companies.json ├─ (copies) ─▶   app     : React website + Node.js API
   server/        ─┘                       │       scheduler (7 AM / 1 PM / 7 PM CT)
                                           │       runs agent/scan.py (Python)
                                           └─▶ SQLite database + daily backups
```

The server uses the **same scanner and company list** as your Mac. When you fix a company (as with TD Synnex),
edit `agent/companies.json` once and run `./server/deploy.sh` to update the server too.

| Folder / file | What it is |
|---|---|
| `server/web/` | React website (Vite + TypeScript) |
| `server/api/` | Node.js API, scheduler, email, database |
| `server/Dockerfile`, `docker-compose.yml` | How the server builds and runs everything |
| `server/Caddyfile` | Web server and HTTPS settings |
| `server/.env.example` | Settings template (passwords go in `.env` on the server only) |
| `server/deploy.sh` | Run on your Mac: copies files to the server and restarts the app |
| `server/setup-server.sh` | Runs once on a new server: updates, Docker, firewall |

**Cost:** about $5–8 a month for the server. Your domain renewal at Squarespace is the same as today.

---

## First-time setup

Allow about an hour. Every command below goes in the Mac **Terminal** unless it says "on the server".

### Step 1. Create an SSH key on your Mac (skip if you have one)

An SSH key lets your Mac log in to the server securely without a password.

```bash
ls ~/.ssh/id_ed25519.pub || ssh-keygen -t ed25519 -C "hawckins22@gmail.com"
```
Press Enter at each question (you may set a passphrase). Then copy the public key:
```bash
pbcopy < ~/.ssh/id_ed25519.pub
```

### Step 2. Rent a server

**Recommended: Hetzner Cloud** (https://www.hetzner.com/cloud). It is inexpensive, has US data centers, and
allows sending email through Gmail.

> Avoid DigitalOcean for this project: it blocks the email ports by default, so email alerts would not send.

1. Create an account, then a project, then **Add Server**.
2. **Location:** Ashburn, VA (US East) or Hillsboro, OR (US West).
3. **Image:** Ubuntu 24.04.
4. **Type:** the smallest shared-CPU plan with at least 2 GB of memory (for example CPX11).
5. **SSH keys:** click **Add SSH key**, paste what you copied in Step 1.
6. Create it, and note the **IPv4 address** (for example `203.0.113.25`). Below, `SERVER_IP` means this address.

Check you can log in, then type `exit`:
```bash
ssh root@SERVER_IP
```
The first time it asks "Are you sure you want to continue connecting?". Type `yes`.

### Step 3. Point jobs.naruadesign.com at the server

Your domain's DNS is managed at Squarespace. Adding this record does **not** change naruadesign.com itself.

1. Sign in at https://account.squarespace.com/domains and open **naruadesign.com**.
2. Go to **DNS** → **DNS Settings** → **Custom records** → **Add record**.
3. Fill in **Host:** `jobs`, **Type:** `A`, **Data / IP address:** `SERVER_IP`. Leave TTL as is. Save.
4. Wait a few minutes, then check it from your Mac. It should print your server's IP:
   ```bash
   dig +short jobs.naruadesign.com
   ```
   It can take up to an hour. Wait until it shows the IP before Step 6, or HTTPS will not start yet.

### Step 4. Prepare the server and copy jobsNow to it

```bash
cd /Users/hawckins/Documents/production/jobsNow
./server/deploy.sh root@SERVER_IP --setup
```
This installs system updates, Docker and a firewall that allows only SSH and web traffic, and switches the
server to SSH-key-only login. It then copies the app. It ends with "settings are missing"; that is expected.

### Step 5. Enter your settings on the server

1. Get a Gmail **app password** (16 letters) at https://myaccount.google.com/apppasswords
   (2-Step Verification must be on). The one from your Mac setup works too.
2. Make a random secret and copy it:
   ```bash
   openssl rand -hex 32 | pbcopy
   ```
3. Log in to the server and open the settings file:
   ```bash
   ssh root@SERVER_IP
   cd ~/jobsnow/server && cp .env.example .env && nano .env
   ```
4. Fill in:
   - `ADMIN_PASSWORD`: the password you'll use on the website to mark postings. Make it long.
   - `SESSION_SECRET`: paste the random secret.
   - `GMAIL_APP_PASSWORD`: the 16-letter app password.

   Save with **Ctrl+O**, Enter, then **Ctrl+X**. Type `exit` to leave the server.

### Step 6. Start it

```bash
./server/deploy.sh
```
The first build takes a few minutes. When it finishes, open **https://jobs.naruadesign.com**.
- The HTTPS certificate is created automatically on the first visit. If the page doesn't load, wait a minute and
  try again.
- The first check starts about 20 seconds after startup and takes a few minutes. You'll get an email when it ends.

### Step 7. Turn off the Mac's automatic checks

Do this **only after** the server has emailed you at least once:
```bash
./uninstall.sh
```
This stops the 7 AM / 7 PM checks on the Mac. Everything else stays, so you can still check from the Mac by hand
anytime: `./jobsnow run --force`. To turn the Mac schedule back on: `./install.sh`.

---

## Everyday use

**Update the server** after any change (for example, editing `agent/companies.json`):
```bash
./server/deploy.sh
```

**Server commands.** Log in first with `ssh root@SERVER_IP`, then `cd ~/jobsnow/server`:

| To… | Run |
|---|---|
| See what the app is doing (live log; Ctrl+C to stop) | `docker compose logs -f app` |
| Check now instead of waiting | `docker compose exec app node src/cli.js scan` |
| Check only some sources (testing) | `docker compose exec app node src/cli.js scan --only "Microsoft,TD Synnex"` |
| Last check and failing sources | `docker compose exec app node src/cli.js status` |
| Send a test email | `docker compose exec app node src/cli.js test-email` |
| Restart after editing `.env` | `docker compose up -d` |
| Stop / start everything | `docker compose down` / `docker compose up -d` |

### Backups

The server's data lives in `~/jobsnow/server/data/` (the same layout as `server/data/` on your Mac). After every
check it saves a copy of the database in `server/data/backups/`, keeping the last 14. To download them to your Mac:
```bash
scp -r jobsnow:jobsnow/server/data/backups ~/Downloads/jobsnow-server-backups
```
`deploy.sh` never uploads or deletes `server/data`, so the Mac's and the server's databases stay separate.

Also turn on **Backups** for the server in the Hetzner console (about 20% of the server price). That snapshots
the whole server daily.

### Local copy on your Mac

On the Mac, everything is in `server/data/jobsnow.db`: Mac checks (`./jobsnow run`) are written straight into it,
and the local copy of the React app reads it. `./jobsnow open` opens https://jobs.naruadesign.com, refreshes the
online part of that database (runs, postings, marks), and opens the local app at http://localhost:4310. Mac checks
are labelled "checked on Mac"; they stay on the Mac and are not uploaded, and new ones appear in the local app
right away. If the online site can't be reached, the last downloaded copy is used. The local copy is read-only: make marks on the online site, and run
`./jobsnow open` again to refresh it. Stop it with `./jobsnow local-stop`.
It needs Node.js on the Mac (`brew install node`); the first run installs packages and builds the app.
The URL and port are `online_url` and `local_port` in `config.json`.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Site doesn't load / certificate error | `dig +short jobs.naruadesign.com` must print the server IP. Then check `docker compose logs caddy`. |
| "Admin sign-in is off" | `ADMIN_PASSWORD` is empty in `.env`. Set it, then `docker compose up -d`. |
| Forgot the admin password | Change `ADMIN_PASSWORD` in `.env`, then `docker compose up -d`. |
| No emails | Run the `test-email` command above. The password must be the 16-letter app password. "Connection timeout" means the hosting company blocks email ports; ask them to open port 587. |
| A company keeps failing | Look at `status`. Sites change their addresses; fix the entry in `agent/companies.json` and deploy. Some career sites also block requests from data centers. If a company fails only on the server, check it from the Mac with `./jobsnow run --force --only "Company"`. |
| Server ran out of disk | `docker system prune -af` removes old build files (your data is kept). |

---

## Working on the code (optional)

To run it on your Mac with hot reload:
```bash
cd server/api && cp .env.dev.example .env.dev && npm install && npm run dev     # API on :3000
cd server/web && npm install && npm run dev                                     # site on http://localhost:5173
```
Run a test check into the local database: `cd server/api && npm run cli -- scan --only "Amazon,Remotive"`.
The local admin password is `dev-password` (from `.env.dev`).
