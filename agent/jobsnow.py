#!/usr/bin/env python3
"""jobsNow — local job-alert runner for macOS.

  python3 agent/jobsnow.py run [--force] [--if-due HOURS] [--only "Nvidia,Amazon"]
  python3 agent/jobsnow.py status
  python3 agent/jobsnow.py list [--runs N]
  python3 agent/jobsnow.py open [--online-only]      online app + local copy (online data + Mac checks)
  python3 agent/jobsnow.py local-stop                stop the local copy
  python3 agent/jobsnow.py add-web FILE.json
  python3 agent/jobsnow.py email-setup
  python3 agent/jobsnow.py test-notify | test-email

History lives in server/data/jobsnow.db: the same SQLite database the jobsNow React app (server/) uses, so the
local app shows the Mac's checks plus a copy of the online app's. Settings: config.json.
Logs: ~/Library/Logs/jobsNow/jobsnow.log
Standard library only.
"""
import argparse, datetime as dt, fcntl, signal, getpass, html, json, os, shutil, smtplib, socket, subprocess, sys, time, urllib.request
from email.message import EmailMessage
from pathlib import Path

AGENT = Path(__file__).resolve().parent
ROOT = AGENT.parent
sys.path.insert(0, str(AGENT))
import scan  # noqa: E402

LOGS = Path.home() / "Library" / "Logs" / "jobsNow"
CONFIG = ROOT / "config.json"
KEYCHAIN_SERVICE = "jobsNow-gmail"
SERVER = ROOT / "server"
LOCAL_DATA = SERVER / "data"  # jobsnow.db: all history on this Mac (never deployed)
LOCK = LOCAL_DATA / ".mac-run.lock"
LOCAL_PID = LOCAL_DATA / "local.pid"
ONLINE_CACHE = LOCAL_DATA / "online.json"  # last download from the online app, used when offline
OLD_DATA = ROOT / "data"  # JSON history from before the database; moved into it automatically
CENTRAL_TZ = "America/Chicago"

DEFAULT_CONFIG = {
    "notify": True,
    "email": {"enabled": False, "to": "", "from": ""},
    "max_catchup_days": 7,
    "keep_runs": 400,
    "online_url": "https://jobs.naruadesign.com",
    "local_port": 4310,
}


# ------------------------------------------------------------------ small helpers
def now_utc():
    return dt.datetime.now(dt.timezone.utc)


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except FileNotFoundError:
        return default


def save(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, indent=1))
    tmp.replace(path)


def config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    user = load(CONFIG, {})
    for k, v in user.items():
        if isinstance(v, dict) and isinstance(cfg.get(k), dict):
            cfg[k].update(v)
        else:
            cfg[k] = v
    return cfg


def local_label(iso, with_date=True):
    """Format an ISO time in US Central, without needing zoneinfo data."""
    t = dt.datetime.fromisoformat(iso)
    try:
        from zoneinfo import ZoneInfo
        t = t.astimezone(ZoneInfo(CENTRAL_TZ))
    except Exception:
        t = t.astimezone()  # Mac local time
    fmt = "%b %-d, %-I:%M %p" if with_date else "%-I:%M %p"
    return t.strftime(fmt)


def window_label(start_iso, end_iso):
    return f"{local_label(start_iso)} – {local_label(end_iso)} CT"


def wait_for_network(max_wait=120):
    """Right after wake the Wi-Fi may not be up yet; wait for it instead of reporting every source as failed."""
    t0 = time.time()
    while time.time() - t0 < max_wait:
        try:
            socket.create_connection(("www.amazon.jobs", 443), timeout=5).close()
            return True
        except OSError:
            time.sleep(5)
    return False


def log(msg):
    print(f"[{dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] {msg}", flush=True)


# ------------------------------------------------------------------ alerts
def notify(title, message, subtitle=""):
    if sys.platform != "darwin":
        log(f"(notification) {title}: {subtitle} {message}")
        return
    tn = shutil.which("terminal-notifier") or next(
        (p for p in ("/opt/homebrew/bin/terminal-notifier", "/usr/local/bin/terminal-notifier") if os.path.exists(p)), None)
    if tn:  # clickable: opens the local app if it is running, otherwise the online one
        cfg = config()
        url = f"http://localhost:{cfg['local_port']}" if local_healthy(cfg["local_port"]) else cfg["online_url"]
        subprocess.run([tn, "-title", title, "-subtitle", subtitle, "-message", message,
                        "-open", url, "-group", "jobsNow", "-sound", "Glass"], check=False)
        return
    esc = lambda s: s.replace("\\", "\\\\").replace('"', '\\"')
    script = f'display notification "{esc(message)}" with title "{esc(title)}" subtitle "{esc(subtitle)}" sound name "Glass"'
    subprocess.run(["osascript", "-e", script], check=False)


def keychain_password(account):
    r = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", account, "-w"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError("Gmail app password not found in Keychain. Run: python3 agent/jobsnow.py email-setup")
    return r.stdout.strip()


def send_email(cfg, subject, text_body, html_body):
    e = cfg["email"]
    sender, to = e.get("from") or e.get("to"), e.get("to")
    if not to:
        raise RuntimeError("Set email.to in config.json")
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = subject, sender, to
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    # 587 + STARTTLS: on some networks Gmail's port 465 drops the connection at AUTH
    with smtplib.SMTP("smtp.gmail.com", 587, timeout=30) as s:
        s.starttls(context=scan.SSL_CTX)
        s.login(sender, keychain_password(sender))
        s.send_message(msg)


def alert(cfg, run):
    n, label = len(run["postings"]), window_label(run["window_start"], run["run_at"])
    failed = [h["source"] for h in run["health"] if not h["ok"]]
    if n:
        top = "; ".join(f'{p["title"]} @ {p["company"]}' for p in run["postings"][:2])
        title, sub, msg = f"jobsNow: {n} new posting{'s' if n > 1 else ''}", label, top + ("…" if n > 2 else "")
    else:
        title, sub, msg = "jobsNow", label, f"No new posting — {label}"
    if cfg.get("notify", True):
        notify(title, msg, sub)

    if cfg["email"].get("enabled"):
        lines = [f"jobsNow: {n} new posting(s), {label}" if n else f"No new posting — {label}", ""]
        rows = []
        for p in run["postings"]:
            rk = f' (F500 #{p["rank"]})' if p.get("rank") else ""
            ap = ", date approx." if p.get("approx_date") else ""
            lines.append(f'{p["title"]} — {p["company"]}{rk} · {p["location"]} · {p["posted"]}{ap}\n  {p["url"]}')
            rows.append(f'<li style="margin:0 0 10px"><a href="{html.escape(p["url"])}"><b>{html.escape(p["title"])}</b></a><br>'
                        f'{html.escape(p["company"])}{html.escape(rk)} · {html.escape(p["location"] or "")} · '
                        f'{html.escape(str(p["posted"]))}{ap}</li>')
        if failed:
            lines += ["", "Sources not reachable this run: " + ", ".join(failed)]
        body_html = (f'<p><b>{html.escape(lines[0])}</b></p><ul style="padding-left:18px">{"".join(rows)}</ul>'
                     + (f'<p style="color:#666">Sources not reachable this run: {html.escape(", ".join(failed))}</p>' if failed else ""))
        subj = f"jobsNow: {n} new posting{'s' if n != 1 else ''} ({label})" if n else f"jobsNow: No new posting ({label})"
        try:
            send_email(cfg, subj, "\n".join(lines), body_html)
            log("email sent")
        except Exception as ex:
            log(f"email failed: {ex}")


# ------------------------------------------------------------------ database (server/data/jobsnow.db)
# The Node code in server/api owns the database; this file reads and writes it through server/api/src/cli.js.
def db_cli(cfg, *args):
    node = find_node()
    if not node:
        raise RuntimeError("Node.js is needed (it runs the jobsNow database). Install it with: brew install node")
    env = local_env(cfg, node)
    LOCAL_DATA.mkdir(parents=True, exist_ok=True)
    ensure_api(env)
    if args[0] != "import-mac":
        migrate_old_data(cfg)
    r = subprocess.run([node, "src/cli.js", *map(str, args)], cwd=SERVER / "api", env=env, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError((r.stderr.strip().splitlines() or ["database command failed"])[-1])
    return r.stdout


def migrate_old_data(cfg):
    """One time: move the old data/*.json history into the database, keeping the files as a backup."""
    runs = OLD_DATA / "runs.json"
    if not runs.exists():
        return
    args = ["import-mac", runs] + (["--state", OLD_DATA / "state.json"] if (OLD_DATA / "state.json").exists() else [])
    log(db_cli(cfg, *args).strip())
    dest = LOCAL_DATA / "backups" / f"mac-json-{dt.date.today().isoformat()}"
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(OLD_DATA), str(dest))
    log(f"moved the old data/ folder to {dest}")


def mac_state(cfg, runs=0):
    """Last success/attempt of Mac checks, posting keys already alerted, and the newest `runs` Mac runs."""
    return json.loads(db_cli(cfg, "mac-state", "--runs", runs))


def record_run(cfg, run, success, attempt_at):
    tmp = LOCAL_DATA / f".record-{os.getpid()}.json"
    save(tmp, {"run": run, "success": success, "attempt_at": attempt_at})
    try:
        db_cli(cfg, "record-run", tmp)
    finally:
        tmp.unlink(missing_ok=True)


# ------------------------------------------------------------------ commands
def cmd_run(a):
    cfg = config()
    LOCAL_DATA.mkdir(parents=True, exist_ok=True)
    state = mac_state(cfg)
    last = state["last_success_at"]
    if a.if_due and last and not a.force:
        age_h = (now_utc() - dt.datetime.fromisoformat(last)).total_seconds() / 3600
        if age_h < a.if_due:
            log(f"skip: last successful run was {age_h:.1f} h ago (< {a.if_due} h)")
            return 0

    lock = open(LOCK, "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        log("skip: another run is in progress")
        return 0

    # catch-up window: since the last successful run (at least 24 h, at most max_catchup_days)
    now = now_utc()
    start = now - dt.timedelta(hours=scan.WINDOW_HOURS)
    if last:
        start = max(min(dt.datetime.fromisoformat(last), start), now - dt.timedelta(days=cfg["max_catchup_days"]))

    companies = load(AGENT / "companies.json", None)
    seen = set(state["seen"])
    if not wait_for_network():
        log("no network after 2 minutes; skipping this run (the next scheduled run or wake will catch up)")
        record_run(cfg, None, False, now.isoformat())
        return 1
    log(f"run: window from {start.isoformat()} ({(now - start).total_seconds() / 3600:.0f} h)")
    t0 = time.time()
    only = a.only.split(",") if a.only else None
    new, health, ws, ra = scan.scan(companies, seen, only, start=start)
    ok = sum(h["ok"] for h in health)
    if not ok:  # everything failed — usually a network blip; retry once
        log("every source failed; retrying in 2 minutes")
        time.sleep(120)
        new, health, ws, ra = scan.scan(companies, seen, only, start=start)
        ok = sum(h["ok"] for h in health)
    log(f"done in {time.time() - t0:.0f}s: {len(new)} new, {ok}/{len(health)} sources answered")
    for h in health:
        if not h["ok"]:
            log(f"  source failed: {h['source']} — {h['error']}")

    run = {"run_at": ra, "window_start": ws, "postings": new, "health": health, "kind": "scan"}
    # only a real, at-least-partly-successful full run moves the window
    record_run(cfg, run, bool(ok and not a.only), ra)
    alert(cfg, run)
    return 0


def cmd_add_web(a):
    """Merge postings found by the optional Claude web-search task (list of posting dicts)."""
    cfg = config()
    items = load(a.file, [])
    state = mac_state(cfg, runs=6)
    seen = set(state["seen"])
    sigs = {(p["company"].lower(), p["title"].lower()) for r in state["runs"] for p in r["postings"]}
    fresh = []
    for p in items:
        p.setdefault("key", "web:" + p.get("url", ""))
        p.setdefault("approx_date", True)
        p.setdefault("rank", None)
        p.setdefault("location", "")
        if p["key"] in seen or (p["company"].lower(), p["title"].lower()) in sigs:
            continue
        fresh.append(p)
    ra = now_utc().isoformat()
    run = {"run_at": ra, "window_start": (now_utc() - dt.timedelta(hours=24)).isoformat(), "postings": fresh,
           "health": [{"source": "Web search (Claude)", "ok": True, "matches": len(fresh)}], "kind": "web"}
    record_run(cfg, run, False, None)
    print(json.dumps({"added": len(fresh), "skipped": len(items) - len(fresh)}))
    if fresh:
        alert(cfg, run)


def cmd_status(_):
    cfg = config()
    state = mac_state(cfg, runs=cfg["keep_runs"])
    runs = state["runs"]  # newest first
    print(f"Folder:          {ROOT}")
    print(f"Database:        {LOCAL_DATA / 'jobsnow.db'}")
    print(f"Last successful: {local_label(state['last_success_at']) + ' CT' if state.get('last_success_at') else 'never'}")
    print(f"Last attempt:    {local_label(state['last_attempt_at']) + ' CT' if state.get('last_attempt_at') else 'never'}")
    print(f"Mac runs:        {len(runs)}   Postings recorded: {sum(len(r['postings']) for r in runs)}")
    scans = [r for r in runs if r.get("kind") != "web"]
    if scans:
        bad = [h["source"] for h in scans[0]["health"] if not h["ok"]]
        print(f"Last scan:       {len(scans[0]['postings'])} new; sources failed: {', '.join(bad) or 'none'}")
    if sys.platform == "darwin":
        for label, what in (("com.jobsnow.agent", "7:00 AM and 7:00 PM; runs on wake if missed"),
                            ("com.jobsnow.login", "catch-up check at login")):
            r = subprocess.run(["launchctl", "print", f"gui/{os.getuid()}/{label}"], capture_output=True, text=True)
            print(f"Scheduler:       {label}: {'loaded (' + what + ')' if r.returncode == 0 else 'NOT loaded, run ./install.sh'}")
    print(f"Online app:      {cfg['online_url']}")
    port = cfg["local_port"]
    print(f"Local app:       {'running at http://localhost:%d' % port if local_healthy(port) else 'not running (./jobsnow open)'}")
    print(f"Log:             {LOGS / 'jobsnow.log'}")


def cmd_list(a):
    for r in reversed(mac_state(config(), runs=a.runs)["runs"]):
        print(f"\n== {local_label(r['run_at'])} CT — {len(r['postings'])} new ({r.get('kind', 'scan')})")
        if not r["postings"]:
            print("   No new posting")
        for p in r["postings"]:
            rk = f" (F500 #{p['rank']})" if p.get("rank") else ""
            print(f"   {p['title']} — {p['company']}{rk} · {p['location']}\n     {p['url']}")


def open_url(url):
    subprocess.run(["open" if sys.platform == "darwin" else "xdg-open", url], check=False)


def find_node():
    return shutil.which("node") or next(
        (p for p in ("/opt/homebrew/bin/node", "/usr/local/bin/node") if os.path.exists(p)), None)


def local_env(cfg, node):
    return dict(os.environ, PATH=f"{Path(node).parent}:{os.environ.get('PATH', '')}",
                PORT=str(cfg["local_port"]), DATA_DIR=str(LOCAL_DATA), SCHEDULER="false", EMAIL_ENABLED="false",
                COOKIE_SECURE="false", ADMIN_PASSWORD="",  # read-only: marks are made on the online site
                NODE_OPTIONS="--disable-warning=ExperimentalWarning")


def ensure_api(env):
    api = SERVER / "api"
    if not (api / "node_modules").exists():
        log("Installing the jobsNow app's packages (first time only)…")
        subprocess.run(["npm", "ci", "--omit=dev"], cwd=api, env=env, check=True, stdout=subprocess.DEVNULL)


def build_local(env):
    """Install packages and build the React app when missing or older than its source."""
    web = SERVER / "web"
    ensure_api(env)
    built = web / "dist" / "index.html"
    sources = [f for f in (web / "src").rglob("*") if f.is_file()] + [web / "index.html", web / "package.json"]
    if not built.exists() or max(f.stat().st_mtime for f in sources) > built.stat().st_mtime:
        print("Building the React app…")
        if not (web / "node_modules").exists():
            subprocess.run(["npm", "ci"], cwd=web, env=env, check=True)
        subprocess.run(["npm", "run", "build"], cwd=web, env=env, check=True, stdout=subprocess.DEVNULL)


def local_healthy(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1) as r:
            return r.status == 200
    except Exception:
        return False


def stop_local():
    try:
        pid = int(LOCAL_PID.read_text())
    except (FileNotFoundError, ValueError):
        return False
    LOCAL_PID.unlink(missing_ok=True)
    cmd = subprocess.run(["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True).stdout
    if "src/index.js" not in cmd:  # already gone, or the PID now belongs to something else
        return False
    os.kill(pid, signal.SIGTERM)
    for _ in range(20):
        if subprocess.run(["ps", "-p", str(pid)], capture_output=True).returncode:
            break
        time.sleep(0.1)
    return True


def sync_local(cfg):
    """Replace the online part of the Mac's database with a fresh download (or the last saved copy)."""
    try:
        return True, db_cli(cfg, "sync", "--url", cfg["online_url"], "--cache", ONLINE_CACHE).strip()
    except RuntimeError as e:
        return False, str(e)


def cmd_open(a):
    """Open the online app, then refresh the local copy (online data + Mac checks) and open that too."""
    cfg = config()
    url, port = cfg["online_url"].rstrip("/"), cfg["local_port"]
    print("Online app:", url)
    open_url(url)
    if a.online_only:
        return 0

    node = find_node()
    if not node:
        sys.exit("Node.js is needed for the local copy. Install it with: brew install node")
    env = local_env(cfg, node)
    LOCAL_DATA.mkdir(parents=True, exist_ok=True)
    build_local(env)

    stop_local()  # restart so the local copy always runs the current code
    ok, msg = sync_local(cfg)
    print(msg if ok else f"Couldn't update the local app's data ({msg}). Showing what it had.")

    LOGS.mkdir(parents=True, exist_ok=True)
    with open(LOGS / "local-app.log", "a") as logf:
        proc = subprocess.Popen([node, "src/index.js"], cwd=SERVER / "api", env=env, stdout=logf,
                                stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    LOCAL_PID.write_text(str(proc.pid))
    for _ in range(50):
        if local_healthy(port):
            break
        if proc.poll() is not None:
            sys.exit(f"The local copy didn't start. See {LOGS / 'local-app.log'}")
        time.sleep(0.2)
    local = f"http://localhost:{port}"
    print(f"Local copy:     {local}   (stop it with: ./jobsnow local-stop)")
    open_url(local)
    return 0


def cmd_local_stop(_):
    print("Local copy stopped." if stop_local() else "Local copy was not running.")


def cmd_email_setup(_):
    cfg = load(CONFIG, json.loads(json.dumps(DEFAULT_CONFIG)))
    addr = input("Gmail address to send from (and to): ").strip()
    pw = getpass.getpass("Gmail app password (16 characters, from myaccount.google.com/apppasswords): ").replace(" ", "")
    if len(pw) != 16 or not pw.isalpha():
        sys.exit("That is not an app password (expected 16 letters). Your normal Google password will not work.\n"
                 "Turn on 2-Step Verification, then create one at https://myaccount.google.com/apppasswords")
    r = subprocess.run(["security", "add-generic-password", "-U", "-s", KEYCHAIN_SERVICE, "-a", addr, "-w", pw],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("Could not save to Keychain: " + r.stderr.strip())
    cfg.setdefault("email", {}).update({"enabled": True, "to": addr, "from": addr})
    save(CONFIG, cfg)
    print("Saved. Password is in your login Keychain (service 'jobsNow-gmail'). Sending a test email…")
    cmd_test_email(None)


def cmd_test_notify(_):
    notify("jobsNow", "Notifications are working.", "Test")


def cmd_test_email(_):
    cfg = config()
    send_email(cfg, "jobsNow test email", "Email alerts are working.", "<p>Email alerts are working.</p>")
    print("Test email sent to", cfg["email"]["to"])


def main():
    ap = argparse.ArgumentParser(prog="jobsnow")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="scan now")
    r.add_argument("--force", action="store_true", help="ignore --if-due")
    r.add_argument("--if-due", type=float, default=0, help="skip if the last successful run is newer than this many hours")
    r.add_argument("--only", default=None, help="comma list of sources (testing; does not move the window)")
    sub.add_parser("status")
    l = sub.add_parser("list"); l.add_argument("--runs", type=int, default=4)
    o = sub.add_parser("open", help="open the online app and the local copy (online data + Mac checks)")
    o.add_argument("--online-only", action="store_true", help="only open the online app")
    sub.add_parser("local-stop", help="stop the local copy")
    w = sub.add_parser("add-web"); w.add_argument("file")
    sub.add_parser("email-setup"); sub.add_parser("test-notify"); sub.add_parser("test-email")
    a = ap.parse_args()
    fn = {"run": cmd_run, "status": cmd_status, "list": cmd_list, "open": cmd_open, "local-stop": cmd_local_stop, "add-web": cmd_add_web,
          "email-setup": cmd_email_setup, "test-notify": cmd_test_notify, "test-email": cmd_test_email}[a.cmd]
    try:
        sys.exit(fn(a) or 0)
    except PermissionError as e:
        log(f"PERMISSION ERROR: {e}\nmacOS is blocking access to this folder for background jobs. "
            f"See README → 'Allow the scheduler into Documents'.")
        sys.exit(2)


if __name__ == "__main__":
    main()
