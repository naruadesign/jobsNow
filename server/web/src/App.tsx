import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, type Mark, type Session, type TrackerData } from "./api";
import { scanTimesLabel } from "./format";
import HealthPanel from "./components/HealthPanel";
import RunSection from "./components/RunSection";
import StatsStrip from "./components/StatsStrip";
import ThemeToggle from "./components/ThemeToggle";

type View = "open" | "applied" | "all";
const VIEWS: { id: View; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "applied", label: "Applied" },
  { id: "all", label: "All" },
];
const REFRESH_MS = 5 * 60e3;

function storedView(): View {
  try {
    const v = localStorage.getItem("jn-view");
    if (v === "open" || v === "applied" || v === "all") return v;
  } catch {
    /* storage blocked */
  }
  return "open";
}

export default function App() {
  const [data, setData] = useState<TrackerData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [session, setSession] = useState<Session>({ admin: false, loginEnabled: false });
  const [view, setView] = useState<View>(storedView);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api.tracker());
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    api.session().then(setSession).catch(() => {});
    const t = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  function chooseView(v: View) {
    setView(v);
    try {
      localStorage.setItem("jn-view", v);
    } catch {
      /* storage blocked */
    }
  }

  async function toggleMark(key: string, status: Mark) {
    if (!data) return;
    const prev = data.marks[key];
    const next = prev === status ? null : status;
    const marks = { ...data.marks };
    if (next) marks[key] = next;
    else delete marks[key];
    setData({ ...data, marks });
    setActionError(null);
    try {
      await api.setMark(key, next);
    } catch (err) {
      setData((d) => (d ? { ...d, marks: prev ? { ...d.marks, [key]: prev } : omit(d.marks, key) } : d));
      if (err instanceof ApiError && err.status === 401) setSession((s) => ({ ...s, admin: false }));
      setActionError(`Couldn't save that mark: ${(err as Error).message}`);
    }
  }

  const runs = data?.runs ?? [];
  const marks = data?.marks ?? {};
  const sections = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return runs
      .map((run) => ({
        run,
        visible: run.postings.filter((p) => {
          const m = marks[p.key];
          if (view === "open" && m) return false;
          if (view === "applied" && m !== "applied") return false;
          return !needle || [p.title, p.company, p.location, p.source].join(" ").toLowerCase().includes(needle);
        }),
      }))
      .filter(({ visible }) => !((needle || view === "applied") && !visible.length));
  }, [runs, marks, view, q]);

  const times = scanTimesLabel(data?.scan_hours ?? [7, 13, 19]);

  const env = data?.env;

  return (
    <div className="wrap">
      {env && env !== "production" ? (
        <p className={"envbar " + env} role="note">
          {env === "staging" ? "Staging" : "Development"}: test copy, not the live jobsNow site.
        </p>
      ) : null}
      <header>
        <div className="titlebar">
          <div className="brand">
            <img className="logo" src="/narua-logo.svg" alt="Narua" width="166" height="48" />
            <h1>
              jobs<span>Now</span>
            </h1>
          </div>
          <ThemeToggle />
        </div>
        <p className="sub">
          New US postings for Frontend, UI, UX, React, Node, Design Technologist and Creative Technologist roles. Sources:
          Fortune 500 top 100 career sites and job boards. Checked at {times} Central.
        </p>
      </header>

      <StatsStrip runs={runs} />

      <div className="filters">
        <label className="sr-only" htmlFor="q">
          Filter postings
        </label>
        <input
          id="q"
          type="search"
          placeholder="Filter by title, company or location"
          autoComplete="off"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="seg" role="group" aria-label="Show">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => chooseView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {actionError ? (
        <p className="msg bad" role="alert">
          {actionError}
        </p>
      ) : null}

      <main>
        {!data && loadError ? (
          <div className="empty">
            <h2>Couldn't load the tracker</h2>
            <p className="note">
              {loadError}.{" "}
              <button type="button" className="linkbtn" onClick={load}>
                Try again
              </button>
            </p>
          </div>
        ) : !data ? (
          <p className="quiet">Loading…</p>
        ) : !runs.length ? (
          <div className="empty">
            <h2>Waiting for the first check</h2>
            <p className="note">
              Each check adds its new postings here, with a link to each one. A check that finds nothing shows "No new
              posting" for that window. The server checks at {times} Central.
            </p>
          </div>
        ) : sections.length ? (
          sections.map(({ run, visible }) => (
            <RunSection key={run.id} run={run} visible={visible} marks={marks} admin={session.admin} onMark={toggleMark} />
          ))
        ) : (
          <p className="quiet">{view === "applied" ? "Nothing marked Applied yet." : "No postings match this filter."}</p>
        )}
      </main>

      <HealthPanel runs={runs} />
    </div>
  );
}

function omit<T>(obj: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _drop, ...rest } = obj;
  return rest;
}
