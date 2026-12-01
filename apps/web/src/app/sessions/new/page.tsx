"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { SessionPublic } from "@/lib/sessions/types-client";

type ArtifactsPayload = {
  counts: SessionPublic["artifacts"];
  console: Array<{ id: string; level: string; text: string; ts: string }>;
  network: Array<{
    id: string;
    phase: string;
    method?: string;
    url?: string;
    status?: number;
    errorText?: string;
    ts: string;
  }>;
  screenshots: Array<{ id: string; label: string; ts: string }>;
};

function defaultTargetUrl(): string {
  // Static HTML fixture runs console + fetch immediately (no React hydration wait).
  if (typeof window === "undefined") {
    return "http://127.0.0.1:3847/fixtures/fail.html";
  }
  return `${window.location.origin}/fixtures/fail.html`;
}

export default function NewSessionPage() {
  const [title, setTitle] = useState("Failing fixture capture");
  const [targetUrl, setTargetUrl] = useState("");
  const [session, setSession] = useState<SessionPublic | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactsPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTargetUrl(defaultTargetUrl());
  }, []);

  const refreshArtifacts = useCallback(async (id: string) => {
    const res = await fetch(`/api/sessions/${id}/artifacts`);
    if (!res.ok) return;
    setArtifacts((await res.json()) as ArtifactsPayload);
  }, []);

  const refreshSession = useCallback(async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`);
    if (!res.ok) return;
    const body = (await res.json()) as { session: SessionPublic };
    setSession(body.session);
    await refreshArtifacts(id);
  }, [refreshArtifacts]);

  useEffect(() => {
    if (!session || session.status !== "running") return;
    const timer = setInterval(() => {
      void refreshSession(session.id);
    }, 2000);
    return () => clearInterval(timer);
  }, [session, refreshSession]);

  const canStart = useMemo(() => {
    if (busy) return false;
    if (!session) return Boolean(targetUrl);
    return session.status === "created" || session.status === "stopped" || session.status === "failed";
  }, [busy, session, targetUrl]);

  const canStop = useMemo(() => {
    if (busy || !session) return false;
    return session.status === "running" || session.status === "starting";
  }, [busy, session]);

  async function createAndStart() {
    setBusy(true);
    setError(null);
    try {
      const createRes = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, targetUrl }),
      });
      const createBody = await createRes.json();
      if (!createRes.ok) throw new Error(createBody.error?.formErrors?.[0] ?? createBody.error ?? "Create failed");

      const created = createBody.session as SessionPublic;
      setSession(created);

      const startRes = await fetch(`/api/sessions/${created.id}/start`, { method: "POST" });
      const startBody = await startRes.json();
      if (!startRes.ok) {
        setSession(startBody.session ?? created);
        throw new Error(startBody.error ?? "Start failed");
      }
      setSession(startBody.session as SessionPublic);
      await refreshArtifacts(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${session.id}/stop`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Stop failed");
      setSession(body.session as SessionPublic);
      await refreshArtifacts(session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500">
            Pangash · Phase 1
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Capture session</h1>
        </div>
        <Link href="/sessions" className="text-sm text-zinc-600 underline-offset-4 hover:underline">
          All sessions
        </Link>
      </div>

      <section className="space-y-4 border-t border-zinc-200 pt-6">
        <label className="block space-y-1">
          <span className="text-sm text-zinc-600">Title</span>
          <input
            className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={busy || (session?.status === "running")}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-zinc-600">Target URL (opened inside Docker Chromium)</span>
          <input
            className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-zinc-500"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            disabled={busy || (session?.status === "running")}
          />
        </label>
        <p className="text-sm text-zinc-500">
          Default points at{" "}
          <Link href="/fixtures/fail.html" className="underline underline-offset-2">
            /fixtures/fail.html
          </Link>{" "}
          (console error + 404 network).
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void createAndStart()}
            disabled={!canStart}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy && !session ? "Working…" : "Create & start"}
          </button>
          <button
            type="button"
            onClick={() => void stop()}
            disabled={!canStop}
            className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Stop & finalize
          </button>
        </div>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </section>

      {session ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <h2 className="text-lg font-medium">Status</h2>
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-zinc-500">ID</dt>
            <dd className="font-mono">{session.id}</dd>
            <dt className="text-zinc-500">Status</dt>
            <dd className="font-medium uppercase tracking-wide">{session.status}</dd>
            <dt className="text-zinc-500">CDP port</dt>
            <dd className="font-mono">{session.cdpPort ?? "—"}</dd>
            <dt className="text-zinc-500">Container</dt>
            <dd className="font-mono text-xs">{session.containerName ?? "—"}</dd>
            <dt className="text-zinc-500">Artifacts</dt>
            <dd>
              console {session.artifacts.console} · network {session.artifacts.network} ·
              screenshots {session.artifacts.screenshots} · dom {session.artifacts.dom}
            </dd>
          </dl>
          {session.sandboxViewUrl ? (
            <p className="text-sm">
              Sandbox CDP:{" "}
              <a
                className="font-mono text-zinc-800 underline underline-offset-2"
                href={`${session.sandboxViewUrl}/json/version`}
                target="_blank"
                rel="noreferrer"
              >
                {session.sandboxViewUrl}/json/version
              </a>
            </p>
          ) : null}
          {session.error ? <p className="text-sm text-red-600">{session.error}</p> : null}
          <p className="text-sm">
            <Link
              href={`/sessions/${session.id}`}
              className="underline underline-offset-2"
            >
              Open session detail
            </Link>
          </p>
        </section>
      ) : null}

      {artifacts ? (
        <section className="space-y-4 border-t border-zinc-200 pt-6">
          <h2 className="text-lg font-medium">Captured evidence</h2>
          <div>
            <h3 className="text-sm font-medium text-zinc-600">Console</h3>
            <ul className="mt-2 max-h-48 space-y-1 overflow-auto font-mono text-xs">
              {artifacts.console.length === 0 ? (
                <li className="text-zinc-400">None yet</li>
              ) : (
                artifacts.console.map((entry) => (
                  <li key={entry.id}>
                    <span className="uppercase text-zinc-500">{entry.level}</span> {entry.text}
                  </li>
                ))
              )}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-medium text-zinc-600">Network</h3>
            <ul className="mt-2 max-h-48 space-y-1 overflow-auto font-mono text-xs">
              {artifacts.network.length === 0 ? (
                <li className="text-zinc-400">None yet</li>
              ) : (
                artifacts.network.map((entry) => (
                  <li key={entry.id}>
                    {entry.phase} {entry.method ?? ""} {entry.url ?? ""}{" "}
                    {entry.status != null ? `(${entry.status})` : ""}{" "}
                    {entry.errorText ?? ""}
                  </li>
                ))
              )}
            </ul>
          </div>
          <div>
            <h3 className="text my-0 text-sm font-medium text-zinc-600">Screenshots</h3>
            <div className="mt-2 flex flex-wrap gap-3">
              {artifacts.screenshots.length === 0 ? (
                <p className="text-xs text-zinc-400">Captured on stop</p>
              ) : (
                artifacts.screenshots.map((shot) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={shot.id}
                    src={`/api/sessions/${session?.id}/screenshots/${shot.id}`}
                    alt={shot.label}
                    className="max-h-40 rounded border border-zinc-200"
                  />
                ))
              )}
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
