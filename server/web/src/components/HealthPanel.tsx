import type { Run } from "../api";

export default function HealthPanel({ runs }: { runs: Run[] }) {
  const health = runs.find((r) => r.kind !== "web")?.health ?? [];
  if (!health.length) return null;
  const bad = health.filter((h) => !h.ok).length;
  return (
    <details className="health">
      <summary>Source status from the latest check</summary>
      <div className="hgrid">
        {health.map((h) => (
          <span key={h.source} className={"chip " + (h.ok ? "ok" : "bad")} title={h.ok ? `${h.matches ?? 0} matches` : h.error || "failed"}>
            {h.source}
          </span>
        ))}
      </div>
      <p className="note">
        {bad
          ? `${bad} source(s) didn't answer on the last check. Hover a red chip for the reason.`
          : "Every source answered on the last check."}
      </p>
    </details>
  );
}
