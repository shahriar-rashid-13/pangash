"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import type { SandboxClientMsg, SandboxServerMsg } from "@pangash/schema";

const PRESETS = [
  { label: "Demo shop", url: "http://host.docker.internal:4010" },
  { label: "example.com", url: "https://example.com" },
];

const START_COMMAND = "docker compose up -d worker";

type Phase = "idle" | "checking" | "offline" | "starting" | "recording" | "stopping" | "failed";

interface SessionResponse {
  sessionId: string;
  recordingId: string;
  shareUrl: string;
  editToken: string;
  wsUrl: string;
  error?: { message?: string };
}

export function SandboxDesk() {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const [phase, setPhase] = useState<Phase>("checking");
  const [url, setUrl] = useState(PRESETS[1]?.url ?? "https://example.com");
  const [pageUrl, setPageUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [stats, setStats] = useState({ cpuPercent: 0, memoryMb: 0, memoryLimitMb: 0, elapsedMs: 0, maxDurationSec: 300 });
  const [session, setSession] = useState<SessionResponse | null>(null);
  const viewport = useRef({ width: 1280, height: 720 });

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/v1/sandbox/sessions")
      .then((response) => response.json())
      .then((body: { ok?: boolean }) => {
        if (!cancelled) setPhase(body.ok ? "idle" : "offline");
      })
      .catch(() => {
        if (!cancelled) setPhase("offline");
      });
    return () => {
      cancelled = true;
      socketRef.current?.close();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (phase !== "recording") return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.key === "Escape") event.preventDefault();
      send({ type: "key", kind: event.type === "keyup" ? "up" : "down", key: event.key, code: event.code, text: event.key.length === 1 ? event.key : undefined });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, [phase]);

  function send(message: SandboxClientMsg) {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  function point(event: MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * viewport.current.width,
      y: ((event.clientY - rect.top) / rect.height) * viewport.current.height,
    };
  }

  async function start() {
    setError("");
    setPhase("starting");
    const response = await fetch("/api/v1/sandbox/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetUrl: url }),
    });
    const body = (await response.json()) as SessionResponse;
    if (!response.ok || !body.wsUrl) {
      setPhase(response.status === 503 ? "offline" : "failed");
      setError(body.error?.message || "Could not start the sandbox");
      return;
    }
    setSession(body);
    const socket = new WebSocket(body.wsUrl);
    socket.binaryType = "arraybuffer";
    socketRef.current = socket;
    socket.onmessage = (event) => {
      if (typeof event.data !== "string") {
        drawFrame(event.data as ArrayBuffer);
        return;
      }
      const message = JSON.parse(event.data) as SandboxServerMsg;
      if (message.type === "stats") setStats(message);
      if (message.type === "frame-meta") viewport.current = { width: message.width, height: message.height };
      if (message.type === "page") setPageUrl(message.url);
      if (message.type === "status") {
        if (message.state === "recording") setPhase("recording");
        if (message.state === "ready" && body.shareUrl) {
          const path = new URL(body.shareUrl, window.location.origin).pathname;
          router.push(`${path}#edit=${encodeURIComponent(body.editToken)}`);
        }
        if (message.state === "failed") {
          setPhase("failed");
          setError("The sandbox session failed");
        }
      }
      if (message.type === "error") setError(message.message);
    };
    socket.onclose = () => {
      if (socketRef.current === socket) socketRef.current = null;
    };
    const ping = window.setInterval(() => send({ type: "ping" }), 10_000);
    socket.addEventListener("close", () => window.clearInterval(ping));
  }

  function drawFrame(buffer: ArrayBuffer) {
    const canvas = canvasRef.current;
    if (!canvas || buffer.byteLength < 6) return;
    const bytes = new Uint8Array(buffer);
    if (bytes[0] !== 1) return;
    const blob = new Blob([bytes.slice(5)], { type: "image/jpeg" });
    const image = new Image();
    image.onload = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      canvas.width = image.width;
      canvas.height = image.height;
      ctx.drawImage(image, 0, 0);
      URL.revokeObjectURL(image.src);
    };
    image.src = URL.createObjectURL(blob);
  }

  async function stop() {
    if (!session) return;
    setPhase("stopping");
    send({ type: "stop" });
    await fetch(`/api/v1/sandbox/sessions/${session.sessionId}/stop`, { method: "POST" });
  }

  async function copyCommand() {
    await navigator.clipboard.writeText(START_COMMAND);
    setCopied(true);
  }

  const left = Math.max(0, stats.maxDurationSec - Math.round(stats.elapsedMs / 1000));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-72 flex-1 flex-col gap-1 text-sm">
          Address
          <input
            value={pageUrl || url}
            onChange={(event) => {
              setUrl(event.target.value);
              setPageUrl("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && phase === "recording") send({ type: "navigate", url });
              if (event.key === "Enter" && (phase === "idle" || phase === "offline" || phase === "failed")) void start();
            }}
            className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          />
        </label>
        {PRESETS.map((preset) => (
          <button key={preset.url} type="button" className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700" onClick={() => setUrl(preset.url)}>
            {preset.label}
          </button>
        ))}
        {phase !== "recording" && phase !== "starting" && phase !== "stopping" ? (
          <button type="button" className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-950" onClick={() => void start()}>
            Start sandbox
          </button>
        ) : (
          <button type="button" className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white" onClick={() => void stop()}>
            Stop
          </button>
        )}
        <button type="button" className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700" onClick={() => send({ type: "marker", label: "Flag moment" })}>
          Flag moment
        </button>
      </div>

      {phase === "recording" ? (
        <div className="flex gap-2 text-sm">
          <button type="button" onClick={() => send({ type: "history", direction: "back" })}>Back</button>
          <button type="button" onClick={() => send({ type: "history", direction: "forward" })}>Forward</button>
          <button type="button" onClick={() => send({ type: "history", direction: "reload" })}>Reload</button>
          <button type="button" onClick={() => phase === "recording" && send({ type: "navigate", url })}>Go</button>
        </div>
      ) : null}

      {phase === "offline" ? (
        <div className="rounded-md border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          Worker not running — run `{START_COMMAND}`
          <button type="button" className="ml-3 underline" onClick={() => void copyCommand()}>{copied ? "Copied" : "Copy"}</button>
        </div>
      ) : null}
      {phase === "starting" ? <p className="text-sm">Starting browser…</p> : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      <canvas
        ref={canvasRef}
        className="w-full max-w-full rounded-md border border-zinc-300 bg-black dark:border-zinc-700"
        style={{ aspectRatio: `${viewport.current.width} / ${viewport.current.height}` }}
        onMouseMove={(event) => send({ type: "mouse", kind: "move", ...point(event) })}
        onMouseDown={(event) => {
          event.preventDefault();
          const button = event.button === 1 ? 1 : event.button === 2 ? 2 : 0;
          send({ type: "mouse", kind: "down", button, clickCount: 1, ...point(event) });
        }}
        onMouseUp={(event) => {
          const button = event.button === 1 ? 1 : event.button === 2 ? 2 : 0;
          send({ type: "mouse", kind: "up", button, ...point(event) });
        }}
        onContextMenu={(event) => event.preventDefault()}
        onWheel={(event) => {
          event.preventDefault();
          send({ type: "mouse", kind: "wheel", deltaX: event.deltaX, deltaY: event.deltaY, ...point(event) });
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text");
          if (text) send({ type: "text", text });
        }}
        tabIndex={0}
      />

      <section className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Stat label="CPU" value={`${stats.cpuPercent}%`} />
        <Stat label="RAM" value={`${stats.memoryMb} / ${stats.memoryLimitMb} MB`} />
        <Stat label="Time left" value={`${left}s`} />
        <Stat label="State" value={phase} />
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-zinc-200 px-3 py-2 dark:border-zinc-800">
      <div className="text-zinc-500">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}
