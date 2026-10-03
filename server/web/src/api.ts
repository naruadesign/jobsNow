export type Mark = "applied" | "hidden";

export interface Posting {
  key: string;
  source: string;
  company: string;
  rank: number | null;
  title: string;
  url: string;
  location: string;
  posted: string | null;
  approx_date: boolean;
}

export interface SourceHealth {
  source: string;
  ok: boolean;
  matches?: number;
  error?: string;
  secs?: number;
}

export interface Run {
  id: number;
  run_at: string;
  window_start: string;
  kind: "scan" | "web";
  /** "mac" = checked on the Mac with ./jobsnow run */
  origin?: "server" | "mac";
  health: SourceHealth[];
  postings: Posting[];
}

export type AppEnv = "production" | "staging" | "development";

export interface TrackerData {
  generated_at: string;
  /** which server answered; anything but production shows a banner */
  env?: AppEnv;
  scan_hours: number[];
  runs: Run[];
  marks: Record<string, Mark>;
}

export interface Session {
  admin: boolean;
  loginEnabled: boolean;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(`/api${path}`, {
    ...rest,
    credentials: "same-origin",
    headers: json === undefined ? rest.headers : { "Content-Type": "application/json", ...rest.headers },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error || `Request failed (${res.status})`, res.status);
  return body as T;
}

export const api = {
  tracker: () => call<TrackerData>("/tracker"),
  session: () => call<Session>("/session"),
  login: (password: string) => call<{ admin: boolean }>("/login", { method: "POST", json: { password } }),
  logout: () => call<{ admin: boolean }>("/logout", { method: "POST" }),
  setMark: (key: string, status: Mark | null) =>
    call<{ key: string; status: Mark | null }>(`/marks/${encodeURIComponent(key)}`, { method: "PUT", json: { status } }),
};
