import type { Run } from "../api";
import { runLabel } from "../format";

export default function StatsStrip({ runs }: { runs: Run[] }) {
  const last = runs.find((r) => r.kind !== "web");
  const dayAgo = Date.now() - 864e5;
  const new24 = runs.filter((r) => new Date(r.run_at).getTime() > dayAgo).reduce((n, r) => n + r.postings.length, 0);
  const total = runs.reduce((n, r) => n + r.postings.length, 0);
  const health = last?.health ?? [];
  return (
    <div className="strip" aria-live="polite">
      <Stat label="Last check" value={last ? runLabel(last.run_at) : "Not yet"} />
      <Stat label="New in last 24 h" value={runs.length ? new24 : "—"} />
      <Stat label="Total tracked" value={runs.length ? total : "—"} />
      <Stat label="Sources answering" value={health.length ? `${health.filter((h) => h.ok).length} of ${health.length}` : "—"} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <span className="lab">{label}</span>
      <b>{value}</b>
    </div>
  );
}
