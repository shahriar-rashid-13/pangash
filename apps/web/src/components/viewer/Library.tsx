"use client";

import { useEffect, useState } from "react";
import type { Recording } from "@pangash/schema";

export function Library() {
  const [rows, setRows] = useState<Recording[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch("/api/v1/recordings?limit=30");
    if (response.status === 401) {
      setLocked(true);
      setRows([]);
      return;
    }
    const body = (await response.json()) as { recordings: Recording[] };
    setLocked(false);
    setRows(body.recordings);
  }

  useEffect(() => {
    void load();
  }, []);

  async function unlock() {
    const response = await fetch("/api/v1/unlock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ passphrase }),
    });
    if (!response.ok) {
      setError("Wrong passphrase");
      return;
    }
    setError("");
    await load();
  }

  if (locked) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-3 px-6 py-16">
        <h1 className="text-2xl font-semibold tracking-tight">Unlock library</h1>
        <p className="text-sm text-zinc-500">The team passphrase stays on this machine.</p>
        <input value={passphrase} onChange={(event) => setPassphrase(event.target.value)} type="password" className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900" />
        <button type="button" className="rounded-full bg-teal-700 px-3 py-2 text-white" onClick={() => void unlock()}>
          Unlock
        </button>
        {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
      <p className="text-sm text-zinc-500">Recordings on this machine.</p>
      {(rows ?? []).map((row) => (
        <a key={row.id} href={`/r/${row.id}`} className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm transition hover:border-teal-300 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-3">
            <strong className="truncate">{row.title || row.page.url}</strong>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${row.status === "ready" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100"}`}>{row.status}</span>
          </div>
          <p className="mt-1 truncate text-xs text-zinc-500">{row.page.url}</p>
          <p className="mt-2 text-xs text-zinc-500">
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800 dark:bg-sky-950 dark:text-sky-200">{row.source}</span>
            <span className="ml-2 font-mono">{row.counts.network} net</span>
            <span className="ml-2 font-mono">{row.counts.console} logs</span>
            <span className="ml-2 font-mono">{row.counts.actions} actions</span>
          </p>
        </a>
      ))}
      {rows?.length === 0 ? <p className="text-sm text-zinc-500">No recordings yet.</p> : null}
    </main>
  );
}
