import type { Mark, Posting } from "../api";
import { postedLabel, safeUrl } from "../format";

interface Props {
  posting: Posting;
  mark: Mark | undefined;
  fresh: boolean;
  admin: boolean;
  onMark: (key: string, status: Mark) => void;
}

export default function JobCard({ posting: p, mark, fresh, admin, onMark }: Props) {
  const cls = "job" + (fresh && !mark ? " is-new" : "") + (mark === "hidden" ? " dim" : "");
  return (
    <article className={cls}>
      <div className="main">
        <a className="t" href={safeUrl(p.url)} target="_blank" rel="noopener noreferrer">
          {p.title}
        </a>
        <div className="meta">
          <span className="co">{p.company}</span>
          {p.rank ? <span className="chip">F500 #{p.rank}</span> : null}
          <span>{p.location || "Location not listed"}</span>
          <span>{postedLabel(p)}</span>
          {p.approx_date ? (
            <span className="chip fresh" title="This site only shows the posting day, not the time">
              date approx.
            </span>
          ) : null}
          <span className="lab">via {p.source}</span>
        </div>
      </div>
      {admin ? (
        <div className="acts">
          <button type="button" aria-pressed={mark === "applied"} onClick={() => onMark(p.key, "applied")}>
            {mark === "applied" ? "Applied ✓" : "Applied"}
          </button>
          <button type="button" className="hide" aria-pressed={mark === "hidden"} onClick={() => onMark(p.key, "hidden")}>
            {mark === "hidden" ? "Hidden" : "Hide"}
          </button>
        </div>
      ) : mark ? (
        <div className="acts">
          <span className={"chip " + (mark === "applied" ? "ok" : "muted")}>{mark === "applied" ? "Applied" : "Hidden"}</span>
        </div>
      ) : null}
    </article>
  );
}
