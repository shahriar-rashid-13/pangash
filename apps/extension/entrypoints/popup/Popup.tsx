import { useEffect, useState } from "react";
import { readRecent, type SavedRecording } from "../../lib/settings";

interface Status {
  phase: string;
  error?: string;
  shareUrl?: string;
  startedAt?: number;
}

export function Popup() {
  const [status, setStatus] = useState<Status>({ phase: "idle" });
  const [recent, setRecent] = useState<SavedRecording[]>([]);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function refresh() {
    const next = (await chrome.runtime.sendMessage({ type: "status" })) as Status;
    setStatus(next || { phase: "idle" });
    setRecent(await readRecent());
  }

  async function start(mode: "video" | "screenshot" | "fullpage") {
    const next = (await chrome.runtime.sendMessage({ type: "start", mode })) as Status;
    setStatus(next);
  }

  const elapsed = status.startedAt ? Math.max(0, Math.floor((now - status.startedAt) / 1000)) : 0;
  const label = status.phase === "recording" ? `recording ${String(elapsed).padStart(2, "0")}s` : status.phase;

  return (
    <main style={{ width: 320, padding: 12, fontFamily: "sans-serif" }}>
      <h1 style={{ fontSize: 16, margin: "0 0 8px", display: "flex", alignItems: "center", gap: 8 }}>
        <img src="/pangash-logo.png" alt="" width={28} height={28} />
        Pangash
      </h1>
      <p style={{ margin: "0 0 8px" }}>{label}</p>
      {status.error ? <p style={{ color: "#b91c1c" }}>{status.error}</p> : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {status.phase === "recording" || status.phase === "uploading" ? (
          <button type="button" onClick={() => void chrome.runtime.sendMessage({ type: "stop" }).then(setStatus)}>
            Stop
          </button>
        ) : (
          <>
            <button type="button" onClick={() => void start("video")}>Record tab</button>
            <button type="button" onClick={() => void start("screenshot")}>Screenshot</button>
            <button type="button" onClick={() => void start("fullpage")}>Full page</button>
          </>
        )}
      </div>
      {status.shareUrl ? (
        <p style={{ display: "flex", gap: 8 }}>
          <a href={status.shareUrl} target="_blank" rel="noreferrer">Open recording</a>
          <button type="button" onClick={() => void navigator.clipboard.writeText(status.shareUrl || "")}>Copy link</button>
        </p>
      ) : null}
      <h2 style={{ fontSize: 14 }}>Recent</h2>
      <ul>
        {recent.map((item) => (
          <li key={item.id}>
            <a href={`${item.url}#edit=${encodeURIComponent(item.editToken)}`} target="_blank" rel="noreferrer">
              {item.title || item.id}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
