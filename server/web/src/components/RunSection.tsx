import type { Mark, Posting, Run } from "../api";
import { runLabel, windowLabel } from "../format";
import JobCard from "./JobCard";

interface Props {
  run: Run;
  visible: Posting[];
  marks: Record<string, Mark>;
  admin: boolean;
  onMark: (key: string, status: Mark) => void;
}

export default function RunSection({ run, visible, marks, admin, onMark }: Props) {
  const fresh = new Date(run.run_at).getTime() > Date.now() - 864e5;
  const total = run.postings.length;
  return (
    <section className="run">
      <div className="runhead">
        <h2>{runLabel(run.run_at)}</h2>
        <span className="lab">
          {total} new · {run.kind === "web" ? "web search" : "window " + windowLabel(run.window_start, run.run_at)}
          {run.origin === "mac" ? " · checked on Mac" : ""}
        </span>
      </div>
      {!total ? (
        <p className="quiet">No new posting in this window.</p>
      ) : !visible.length ? (
        <p className="quiet">All postings from this check are marked.</p>
      ) : null}
      {visible.map((p) => (
        <JobCard key={p.key} posting={p} mark={marks[p.key]} fresh={fresh} admin={admin} onMark={onMark} />
      ))}
    </section>
  );
}
