#!/usr/bin/env python3
"""jobsNow scanner — finds US job postings from the last ~24 hours whose titles
match Frontend / UI / UX / React / Node / Design or Creative Technologist.

Standard library only. Usage:
    python3 scan.py --companies companies.json --seen seen.json --out results.json

seen.json : JSON list of posting keys already alerted (optional).
results.json : {"run_at", "window_start", "new": [...], "health": [...]}
"""
import argparse, concurrent.futures as cf, datetime as dt, hashlib, html, json, os, re, sys, time
from pathlib import Path
import ssl, urllib.parse, urllib.request, urllib.error
try:
    import certifi  # optional; fixes python.org builds on macOS without installed certificates
    SSL_CTX = ssl.create_default_context(cafile=certifi.where())
except Exception:
    SSL_CTX = ssl.create_default_context()

# JOBSNOW_HTTP_MODE: live (default) | record (live, and save every response) | replay (answer only from saved
# responses; offline). Saved responses live in $JOBSNOW_FIXTURES (default: <repo>/devenv/fixtures). Used by ./dev.
HTTP_MODE = os.environ.get("JOBSNOW_HTTP_MODE", "live")
FIXTURES = Path(os.environ.get("JOBSNOW_FIXTURES") or Path(__file__).resolve().parent.parent / "devenv" / "fixtures")


def _fixture(url, body):
    key = hashlib.sha256(f"{'POST' if body else 'GET'} {url}\n".encode() + (body or b"")).hexdigest()
    return FIXTURES / "http" / key[:2] / f"{key}.json"


def _save_fixture(url, body, **rec):
    f = _fixture(url, body)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"url": url, "body": body.decode() if body else None, **rec}))


UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"
TIMEOUT = 25
WINDOW_HOURS = 24

# ---------------------------------------------------------------- matching
TITLE_RE = re.compile(r"""(
      front[\s\-]?end
    | \bui\b | \bux\b | \bui\s*/\s*ux\b | \bux\s*/\s*ui\b
    | user[\s\-]interface | user[\s\-]experience
    | \breact(?:\.?js)?\b | \breact[\s\-]native\b
    | \bnode(?:\.?js)?\b
    | \b(?:design|creative)\s+technologist\b
)""", re.I | re.X)

EXCLUDE_RE = re.compile(r"""(
      \bintern(ship)?s?\b | \bco[\-\s]?op\b | \bapprentice | \bjunior\b | \bjr\.?\b
    | entry[\s\-]level | new[\s\-]grad | \bgraduate\b | \bcampus\b | early[\s\-]career
    | \bstudent\b | \b(?:engineer|developer|designer)\s+I\b(?!I)
)""", re.I | re.X)

SEARCH_TERMS = ["frontend", "front end", "UI", "UX", "react", "node", "technologist"]

_states = []
for w in ("Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|"
          "Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|"
          "Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|"
          "North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|"
          "South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|"
          "District of Columbia").split("|"):
    _states.append(w)
US_RE = re.compile(r"(united states|\bUSA?\b|\bU\.S\.|" + "|".join(re.escape(s) for s in _states) +
                   r"|,\s*(A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])\b)",
                   re.I)
NON_US_RE = re.compile(r"\b(india|canada|mexico|united kingdom|\buk\b|ireland|germany|poland|philippines|china|"
                       r"singapore|brazil|costa rica|hungary|israel|japan|australia|netherlands|spain|france|"
                       r"argentina|colombia|romania|czech|egypt|vietnam|malaysia|korea|taiwan)\b", re.I)


def title_ok(title):
    return bool(title) and TITLE_RE.search(title) and not EXCLUDE_RE.search(title)


def us_ok(loc, default=True):
    """True if location text looks US (or is unknown/remote and default=True)."""
    if not loc:
        return default
    if US_RE.search(loc):
        return True
    if NON_US_RE.search(loc):
        return False
    return default


# ---------------------------------------------------------------- http
def http(url, data=None, headers=None, method=None):
    h = {"User-Agent": UA, "Accept": "application/json, text/plain, */*", "Accept-Language": "en-US"}
    if headers:
        h.update(headers)
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        h.setdefault("Content-Type", "application/json")
    if HTTP_MODE == "replay":
        f = _fixture(url, body)
        if not f.exists():
            raise urllib.error.URLError(f"no recorded response for {url} (run ./dev record)")
        rec = json.loads(f.read_text())
        if "status" in rec:
            raise urllib.error.HTTPError(url, rec["status"], "recorded error", None, None)
        return rec["response"]
    req = urllib.request.Request(url, data=body, headers=h, method=method)
    last = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT, context=SSL_CTX) as r:
                raw = r.read()
                data = json.loads(raw.decode("utf-8", "replace"))
                if HTTP_MODE == "record":
                    _save_fixture(url, body, response=data)
                return data
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(2 * (attempt + 1)); continue
            if HTTP_MODE == "record":
                _save_fixture(url, body, status=e.code)
            raise
        except Exception as e:  # timeouts, DNS, proxy refusals
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise last


# ---------------------------------------------------------------- time helpers
CENTRAL = dt.timezone(dt.timedelta(hours=-5))
NOW = CUTOFF = TODAY_C = MIN_DATE = None
MAX_DAYS_AGO = 1


def set_window(start=None, now=None):
    """Window = [start, now]. Default start = now - 24h. Date-only sources accept any posting
    dated on or after the start's calendar day (minus one day of slack), flagged approximate."""
    global NOW, CUTOFF, TODAY_C, MIN_DATE, MAX_DAYS_AGO
    NOW = now or dt.datetime.now(dt.timezone.utc)
    CUTOFF = start or (NOW - dt.timedelta(hours=WINDOW_HOURS))
    TODAY_C = NOW.astimezone(CENTRAL).date()
    MIN_DATE = min(CUTOFF.astimezone(CENTRAL).date(), TODAY_C - dt.timedelta(days=1))
    MAX_DAYS_AGO = (TODAY_C - MIN_DATE).days


set_window()


def workday_days_ago(text):
    t = (text or "").lower()
    if "today" in t:
        return 0
    if "yesterday" in t:
        return 1
    m = re.search(r"(\d+)\+?\s*days?", t)
    if m:
        return 999 if "+" in t else int(m.group(1))
    return None


def ts_ok(ts):
    return ts is not None and ts >= CUTOFF


def date_ok(d):
    return d is not None and d >= MIN_DATE


def posting(source, company, rank, pid, title, url, location, posted, approx):
    # some boards send HTML entities ("&#x28;") in titles and names
    title, company = html.unescape(title).strip(), html.unescape(company or "")
    return {"key": f"{source}:{pid}", "source": source, "company": company, "rank": rank, "title": title,
            "url": url, "location": (location or "").strip(), "posted": posted, "approx_date": approx}


# ---------------------------------------------------------------- sources
def workday(c):
    base = f"https://{c['tenant']}.{c['instance']}.myworkdayjobs.com"
    api = f"{base}/wday/cxs/{c['tenant']}/{c['site']}"
    cands = {}
    for term in SEARCH_TERMS:
        for offset in (0, 20):
            r = http(f"{api}/jobs", {"appliedFacets": {}, "limit": 20, "offset": offset, "searchText": term})
            jobs = r.get("jobPostings") or []
            for j in jobs:
                ago = workday_days_ago(j.get("postedOn"))
                if ago is None or ago > MAX_DAYS_AGO:
                    continue
                if title_ok(j.get("title")) and j.get("externalPath"):
                    cands[j["externalPath"]] = j
            if len(jobs) < 20:
                break
    out = []
    for path, j in cands.items():
        loc, d, country = j.get("locationsText", ""), None, None
        try:
            det = http(f"{api}{path}").get("jobPostingInfo", {})
            if det.get("startDate"):
                d = dt.date.fromisoformat(det["startDate"][:10])
            country = (det.get("country") or {}).get("descriptor")
            loc = det.get("location") or loc
            extra = [x.get("descriptor", "") if isinstance(x, dict) else str(x) for x in det.get("additionalLocations") or []]
            if extra:
                loc = "; ".join([loc] + extra)
        except Exception:
            d = TODAY_C - dt.timedelta(days=workday_days_ago(j.get("postedOn")) or 0)
        if d and not date_ok(d):
            continue
        if country and "united states" not in country.lower() and not US_RE.search(loc):
            continue
        if not country and not us_ok(loc):
            continue
        pid = (j.get("bulletFields") or [path])[0]
        out.append(posting("workday", c["name"], c["rank"], f"{c['tenant']}:{pid}", j["title"],
                           f"{base}/en-US/{c['site']}{path}", loc, str(d) if d else j.get("postedOn"), True))
    return out


def amazon(c):
    out = {}
    for term in SEARCH_TERMS:
        q = urllib.parse.urlencode({"base_query": term, "country": "USA", "sort": "recent", "result_limit": 100})
        r = http(f"https://www.amazon.jobs/en/search.json?{q}")
        for j in r.get("jobs") or []:
            try:
                d = dt.datetime.strptime(j.get("posted_date", "").strip(), "%B %d, %Y").date()
            except ValueError:
                continue
            if not date_ok(d) or not title_ok(j.get("title")):
                continue
            pid = j.get("id_icims") or j.get("job_path")
            out[pid] = posting("amazon", c["name"], c["rank"], pid, j["title"],
                               "https://www.amazon.jobs" + j.get("job_path", ""), j.get("normalized_location") or j.get("location"),
                               str(d), True)
    return list(out.values())


def eightfold(c):
    out = {}
    for term in SEARCH_TERMS:
        q = urllib.parse.urlencode({"domain": c["domain"], "query": term, "location": "United States",
                                    "sort_by": "timestamp", "start": 0, "num": 50})
        # /api/apply/v2/jobs now answers 403 ("Not authorized for PCSX"); /api/pcsx/search is the current API
        r = http(f"https://{c['host']}/api/pcsx/search?{q}").get("data") or {}
        for j in r.get("positions") or []:
            t = j.get("postedTs") or j.get("creationTs")
            ts = dt.datetime.fromtimestamp(t, dt.timezone.utc) if t else None
            locs = "; ".join(j.get("locations") or [])
            if not ts_ok(ts) or not title_ok(j.get("name")) or not us_ok(locs):
                continue
            pid = str(j.get("id"))
            url = f"https://{c['host']}{j.get('positionUrl') or f'/careers/job/{pid}'}"
            out[pid] = posting("eightfold", c["name"], c["rank"], f"{c['domain']}:{pid}", j["name"], url, locs,
                               ts.isoformat(), False)
    return list(out.values())


def oracle_hcm(c):
    out = {}
    for term in SEARCH_TERMS:
        finder = f'findReqs;siteNumber={c["site"]},limit=50,keyword="{term}",sortBy=POSTING_DATES_DESC'
        q = "onlyData=true&expand=requisitionList.secondaryLocations&finder=" + urllib.parse.quote(finder, safe="")
        r = http(f"https://{c['host']}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?{q}")
        items = (r.get("items") or [{}])[0].get("requisitionList") or []
        for j in items:
            try:
                d = dt.date.fromisoformat((j.get("PostedDate") or "")[:10])
            except ValueError:
                continue
            loc = j.get("PrimaryLocation") or ""
            country = j.get("PrimaryLocationCountry") or ""
            if not date_ok(d) or not title_ok(j.get("Title")):
                continue
            if country and country.upper() not in ("US", "USA") and not US_RE.search(loc):
                continue
            pid = str(j.get("Id"))
            out[pid] = posting("oracle_hcm", c["name"], c["rank"], f"{c['host']}:{pid}", j["Title"],
                               f"https://{c['host']}/hcmUI/CandidateExperience/en/sites/{c['site']}/job/{pid}", loc,
                               str(d), True)
    return list(out.values())


# --- job boards with public, dated feeds
def themuse(_):
    out = {}
    for page in range(0, 5):
        q = urllib.parse.urlencode([("category", "Software Engineering"), ("category", "Design and UX"),
                                    ("page", page), ("descending", "true")])
        r = http(f"https://www.themuse.com/api/public/jobs?{q}")
        stop = False
        for j in r.get("results") or []:
            try:
                ts = dt.datetime.fromisoformat(j["publication_date"].replace("Z", "+00:00"))
            except Exception:
                continue
            if ts < CUTOFF:
                stop = True; continue
            locs = "; ".join(l.get("name", "") for l in j.get("locations") or [])
            levels = " ".join(l.get("name", "") for l in j.get("levels") or [])
            if not title_ok(j.get("name")) or "intern" in levels.lower() or "entry" in levels.lower():
                continue
            if not us_ok(locs):
                continue
            pid = str(j.get("id"))
            out[pid] = posting("themuse", (j.get("company") or {}).get("name", "?"), None, pid, j["name"],
                               (j.get("refs") or {}).get("landing_page", ""), locs, ts.isoformat(), False)
        if stop:
            break
    return list(out.values())


REMOTE_OK_LOC = re.compile(r"(^$|worldwide|anywhere|global|united states|\bUSA?\b|americas|north america)", re.I)


def remotive(_):
    out = {}
    for term in ["frontend", "react", "node", "ui", "ux", "technologist"]:
        r = http(f"https://remotive.com/api/remote-jobs?search={urllib.parse.quote(term)}&limit=100")
        for j in r.get("jobs") or []:
            try:
                ts = dt.datetime.fromisoformat(j["publication_date"]).replace(tzinfo=dt.timezone.utc)
            except Exception:
                continue
            loc = j.get("candidate_required_location") or ""
            if ts_ok(ts) and title_ok(j.get("title")) and REMOTE_OK_LOC.search(loc.strip()):
                out[str(j["id"])] = posting("remotive", j.get("company_name", "?"), None, j["id"], j["title"], j["url"],
                                            "Remote — " + loc, ts.isoformat(), False)
    return list(out.values())


def remoteok(_):
    r = http("https://remoteok.com/api")
    out = []
    for j in r[1:] if isinstance(r, list) else []:
        ts = dt.datetime.fromtimestamp(int(j.get("epoch", 0)), dt.timezone.utc)
        loc = j.get("location") or ""
        if ts_ok(ts) and title_ok(j.get("position")) and REMOTE_OK_LOC.search(loc.strip()):
            out.append(posting("remoteok", j.get("company", "?"), None, j["id"], j["position"], j.get("url", ""),
                               "Remote — " + (loc or "Worldwide"), ts.isoformat(), False))
    return out


def himalayas(_):
    out = {}
    for offset in range(0, 400, 20):
        r = http(f"https://himalayas.app/jobs/api?limit=20&offset={offset}")
        jobs = r.get("jobs") or []
        older = 0
        for j in jobs:
            ts = dt.datetime.fromtimestamp(int(j.get("pubDate", 0)), dt.timezone.utc)
            if ts < CUTOFF:
                older += 1; continue
            locs = j.get("locationRestrictions") or []
            if locs and not any("united states" in str(l).lower() for l in locs):
                continue
            if title_ok(j.get("title")):
                pid = j.get("guid") or j.get("applicationLink")
                out[pid] = posting("himalayas", j.get("companyName", "?"), None, pid, j["title"],
                                   j.get("applicationLink") or j.get("guid"), "Remote — " + (", ".join(map(str, locs)) or "Worldwide"),
                                   ts.isoformat(), False)
        if not jobs or older == len(jobs):
            break
    return list(out.values())


ATS = {"workday": workday, "amazon": amazon, "eightfold": eightfold, "oracle_hcm": oracle_hcm}
BOARDS = [("The Muse", themuse), ("Remotive", remotive), ("RemoteOK", remoteok), ("Himalayas", himalayas)]


def run_one(label, fn, arg):
    t0 = time.time()
    try:
        res = fn(arg)
        return label, res, {"source": label, "ok": True, "matches": len(res), "secs": round(time.time() - t0, 1)}
    except Exception as e:
        msg = f"{type(e).__name__}: {e}"[:200]
        return label, [], {"source": label, "ok": False, "error": msg, "secs": round(time.time() - t0, 1)}


def scan(cfg, seen=(), only=None, workers=12, start=None, now=None):
    """Run every source. Returns (new_postings, health, window_start_iso, run_at_iso)."""
    set_window(start, now)
    seen = set(seen)
    tasks = [(c["name"], ATS[c["ats"]], c) for c in cfg["companies"] if c.get("enabled", True)]
    tasks += [(n, f, None) for n, f in BOARDS]
    if only:
        want = {x.strip().lower() for x in only}
        tasks = [t for t in tasks if t[0].lower() in want]
    allp, health = {}, []
    with cf.ThreadPoolExecutor(workers) as ex:
        for label, res, h in ex.map(lambda t: run_one(*t), tasks):
            health.append(h)
            for p in res:
                allp.setdefault(p["key"], p)
    new, sig = [], set()
    for p in sorted(allp.values(), key=lambda p: (p["rank"] or 999, p["company"], p["title"])):
        s = (p["company"].lower(), p["title"].lower(), p["location"].lower()[:40])
        if p["key"] in seen or s in sig:
            continue
        sig.add(s); new.append(p)
    health.sort(key=lambda h: (h["ok"], h["source"]))
    return new, health, CUTOFF.isoformat(), NOW.isoformat()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--companies", default="companies.json")
    ap.add_argument("--seen", default=None)
    ap.add_argument("--out", default="results.json")
    ap.add_argument("--only", default=None, help="comma list of company names/boards to run (testing)")
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--hours", type=float, default=WINDOW_HOURS, help="look-back window in hours")
    a = ap.parse_args()
    cfg = json.load(open(a.companies))
    seen = json.load(open(a.seen)) if a.seen else []
    real_now = dt.datetime.now(dt.timezone.utc)
    start = real_now - dt.timedelta(hours=a.hours)
    meta_file = FIXTURES / "meta.json"
    if HTTP_MODE == "replay":
        # Filter dates as of the recording, so replays find the same postings whenever they run.
        meta = json.loads(meta_file.read_text())
        rec_now = dt.datetime.fromisoformat(meta["recorded_at"])
        new, health, _, _ = scan(cfg, seen, a.only.split(",") if a.only else None, a.workers,
                                 start=rec_now - dt.timedelta(hours=meta["hours"]), now=rec_now)
        ws, ra = (real_now - dt.timedelta(hours=meta["hours"])).isoformat(), real_now.isoformat()
    else:
        new, health, ws, ra = scan(cfg, seen, a.only.split(",") if a.only else None, a.workers, start)
        if HTTP_MODE == "record":
            meta_file.parent.mkdir(parents=True, exist_ok=True)
            meta_file.write_text(json.dumps({"recorded_at": ra, "hours": a.hours, "sources": len(health),
                                             "answered": sum(h["ok"] for h in health)}, indent=1))
    json.dump({"run_at": ra, "window_start": ws, "new": new, "health": health}, open(a.out, "w"), indent=1)
    bad = [h for h in health if not h["ok"]]
    print(f"{len(new)} new postings | {len(health) - len(bad)}/{len(health)} sources OK | wrote {a.out}")
    for h in bad:
        print("  FAILED", h["source"], "-", h["error"])


if __name__ == "__main__":
    main()
