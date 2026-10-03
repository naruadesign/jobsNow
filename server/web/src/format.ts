import type { Posting } from "./api";

const TZ = "America/Chicago";

export const fmtCT = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString("en-US", { timeZone: TZ, ...opts });

export const runLabel = (iso: string) =>
  fmtCT(iso, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";

const short: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
export const windowLabel = (start: string, end: string) => `${fmtCT(start, short)} – ${fmtCT(end, short)}`;

export function postedLabel(p: Posting): string {
  if (!p.posted) return "posted recently";
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.posted)) {
    const d = new Date(p.posted + "T12:00:00");
    return "posted " + d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  const t = new Date(p.posted);
  if (isNaN(t.getTime())) return p.posted;
  const h = Math.max(1, Math.round((Date.now() - t.getTime()) / 36e5));
  return h < 48 ? `posted ${h} h ago` : "posted " + t.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function scanTimesLabel(hours: number[]): string {
  const h12 = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
  const parts = hours.map(h12);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}

/** Postings come from outside job sites: only follow http(s) links. */
export function safeUrl(url: string): string | undefined {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}
