import { useState, type FormEvent } from "react";
import { api, type Session } from "../api";

interface Props {
  session: Session;
  onSession: (s: Session) => void;
}

type Msg = { kind: "ok" | "bad"; text: string } | null;

export default function AdminBar({ session, onSession }: Props) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.login(password);
      setPassword("");
      setOpen(false);
      onSession({ ...session, admin: true });
    } catch (err) {
      setMsg({ kind: "bad", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await api.logout().catch(() => {});
    onSession({ ...session, admin: false });
    setMsg(null);
  }

  if (!session.loginEnabled) return null;

  return (
    <footer className="foot">
      {session.admin ? (
        <>
          <span>Signed in as admin</span>
          <button type="button" className="linkbtn" onClick={signOut}>
            Sign out
          </button>
        </>
      ) : open ? (
        <form onSubmit={signIn}>
          <label className="sr-only" htmlFor="pw">
            Admin password
          </label>
          <input
            id="pw"
            type="password"
            autoComplete="current-password"
            placeholder="Admin password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            required
          />
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <button className="btn" type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="linkbtn" onClick={() => setOpen(true)}>
          Admin sign in
        </button>
      )}
      {msg ? (
        <span className={"msg " + msg.kind} role="status">
          {msg.text}
        </span>
      ) : null}
    </footer>
  );
}
