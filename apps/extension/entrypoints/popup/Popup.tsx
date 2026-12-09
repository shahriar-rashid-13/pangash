import { useEffect, useState } from "react";
import { readRecent, type SavedRecording } from "../../lib/settings";
import "./popup.css";

interface Status {
  phase: string;
  startedAt?: number;
  shareUrl?: string;
  error?: string;
  warnings?: string[];
  recordingId?: string;
  mode?: string;
  waiting?: boolean;
  video?: boolean;
}

const STALE_MS = 60_000;

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function phaseLabel(phase: string): string {
  switch (phase) {
    case "recording":
      return "Recording";
    case "uploading":
      return "Saving…";
    case "done":
      return "Saved";
    case "failed":
      return "Not saved";
    default:
      return "Ready";
  }
}

const send = <T,>(message: Record<string, unknown>) => chrome.runtime.sendMessage(message) as Promise<T>;

export function Popup() {
  const [status, setStatus] = useState<Status>({ phase: "idle" });
  const [recent, setRecent] = useState<SavedRecording[]>([]);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function refresh() {
    const next = await send<Status>({ type: "status" });
    setStatus(next || { phase: "idle" });
    setRecent(await readRecent());
  }

  useEffect(() => {
    void refresh();
    const clock = window.setInterval(() => setNow(Date.now()), 500);
    const poll = window.setInterval(() => void refresh(), 1000);
    return () => {
      window.clearInterval(clock);
      window.clearInterval(poll);
    };
  }, []);

  async function run(message: Record<string, unknown>) {
    setBusy(true);
    setNote("");
    try {
      setStatus(await send<Status>(message));
      await refresh();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function addVideo() {
    setBusy(true);
    setNote("");
    try {
      const next = await send<Status>({ type: "enable-video" });
      if (next.phase === "failed") setNote(next.error || "Video could not start");
      else setStatus(next);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    if (!window.confirm("Discard this recording? It will be deleted.")) return;
    await run({ type: "discard" });
  }

  async function rowAction(type: "delete-saved" | "finish-saved", entry: SavedRecording) {
    if (type === "delete-saved" && !window.confirm(`Delete "${entry.title || entry.id}"?`)) return;
    const result = await send<{ ok: boolean; error?: string }>({ type, entry });
    setNote(result?.ok ? "" : result?.error || "Action failed");
    await refresh();
  }

  const active = status.phase === "recording";
  const saving = status.phase === "uploading";
  const finished = status.phase === "done" || status.phase === "failed";
  const elapsed = status.startedAt ? Math.max(0, Math.floor((now - status.startedAt) / 1000)) : 0;
  const warnings = status.warnings ?? [];

  return (
    <div className="popup">
      <header className="popup__head">
        <h1 className="popup__brand">
          <img src="/pangash-logo.png" alt="" />
          Pangash
        </h1>
        <a className="popup__options" href="#" onClick={(e) => { e.preventDefault(); void chrome.runtime.openOptionsPage(); }}>
          Settings
        </a>
      </header>

      <div className={`status ${active ? "status--recording" : ""} ${status.phase === "failed" ? "status--failed" : ""} ${status.phase === "done" ? "status--done" : ""}`}>
        <span className="status__dot" aria-hidden />
        <span>
          {active && status.waiting ? "Armed" : phaseLabel(status.phase)}
          {active ? ` · ${formatElapsed(elapsed)}` : null}
        </span>
        {finished ? (
          <button type="button" className="status__dismiss" onClick={() => void run({ type: "dismiss" })}>
            Dismiss
          </button>
        ) : null}
      </div>

      {active || saving ? (
        <>
          <button type="button" className="btn-stop" disabled={busy || saving} onClick={() => void run({ type: "stop" })}>
            {saving ? "Saving, please wait…" : "Stop and save"}
          </button>
          {active && status.mode === "video" && !status.video ? (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void addVideo()}>
              Add video to this recording
            </button>
          ) : null}
          {active ? (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void discard()}>
              Discard recording
            </button>
          ) : null}
          {active && status.waiting ? (
            <p className="hint">Waiting for a website. Load a page in this tab and capture starts by itself.</p>
          ) : null}
          <p className="hint">Chrome&apos;s &quot;Cancel&quot; on the yellow bar also stops and saves what was captured.</p>
        </>
      ) : (
        <div className="actions">
          <button type="button" className="action-row" disabled={busy} onClick={() => void run({ type: "start", mode: "video" })}>
            <span className="action-row__icon" aria-hidden>●</span>
            Record tab
          </button>
          <button type="button" className="action-row" disabled={busy} onClick={() => void run({ type: "start", mode: "screenshot" })}>
            <span className="action-row__icon" aria-hidden>▢</span>
            Capture screenshot
          </button>
          <button type="button" className="action-row" disabled={busy} onClick={() => void run({ type: "start", mode: "fullpage" })}>
            <span className="action-row__icon" aria-hidden>⇅</span>
            Full page screenshot
          </button>
        </div>
      )}

      {status.error ? <div className="error-box" role="alert">{status.error}</div> : null}
      {warnings.length > 0 ? (
        <details className="warn-box">
          <summary>{warnings.length} warning{warnings.length > 1 ? "s" : ""}</summary>
          <ul>
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {note ? <div className="error-box" role="alert">{note}</div> : null}

      {status.phase === "done" && status.shareUrl ? (
        <div className="done-row">
          <a href={status.shareUrl} target="_blank" rel="noreferrer">Open recording</a>
          <button type="button" onClick={() => void navigator.clipboard.writeText(status.shareUrl || "")}>Copy link</button>
        </div>
      ) : null}

      <section className="recent">
        <h2>Recent</h2>
        {recent.length === 0 ? <p className="hint">No recordings yet</p> : null}
        <ul>
          {recent.map((item) => {
            const open = `${item.url}#edit=${encodeURIComponent(item.editToken)}`;
            const live = item.status === "recording" && item.id === status.recordingId && (active || saving);
            const stuck = item.status === "recording" && !live && now - item.at > STALE_MS;
            return (
              <li key={item.id} className="recent__row">
                <div className="recent__title">
                  <a href={open} target="_blank" rel="noreferrer" title={item.title || item.id}>{item.title || item.id}</a>
                  <span className={`badge badge--${live ? "live" : stuck ? "failed" : item.status ?? "ready"}`}>
                    {live ? "recording" : stuck ? "unfinished" : item.status ?? "saved"}
                  </span>
                </div>
                <div className="recent__actions">
                  <button type="button" onClick={() => void navigator.clipboard.writeText(item.url)}>Copy link</button>
                  {stuck ? <button type="button" onClick={() => void rowAction("finish-saved", item)}>Finish</button> : null}
                  <button type="button" className="danger" disabled={live} onClick={() => void rowAction("delete-saved", item)}>Delete</button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
