"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Recording } from "@pangash/schema";
import { formatClock } from "@/lib/viewer/clock";

const STUCK_AFTER_MS = 60_000;

export function Library() {
  const [rows, setRows] = useState<Recording[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    const response = await fetch("/api/v1/recordings?limit=100");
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

  const isStuck = (row: Recording) =>
    row.status === "recording" && Date.now() - row.startedAtEpochMs > STUCK_AFTER_MS;

  async function copyLink(row: Recording) {
    // Prefer the tunnel URL from `pangash run --share` so the copied link works for teammates.
    let base = window.location.origin;
    try {
      const response = await fetch("/api/v1/health");
      const body = (await response.json()) as { publicUrl?: string | null };
      if (body.publicUrl) base = body.publicUrl.replace(/\/$/, "");
    } catch {
      /* keep the current origin */
    }
    await navigator.clipboard.writeText(`${base}/r/${row.id}`);
    setNote("Link copied");
  }

  async function rename(row: Recording) {
    const title = draft.trim();
    if (!title) return;
    setBusy(row.id);
    const response = await fetch(`/api/v1/recordings/${row.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: title.slice(0, 200) }),
    });
    setBusy(null);
    if (!response.ok) {
      setNote("Rename failed");
      return;
    }
    setRenaming(null);
    await load();
  }

  async function remove(row: Recording) {
    if (!window.confirm(`Delete "${row.title || row.page.url}"? This cannot be undone.`)) return;
    setBusy(row.id);
    const response = await fetch(`/api/v1/recordings/${row.id}`, { method: "DELETE" });
    setBusy(null);
    if (!response.ok) {
      setNote("Delete failed");
      return;
    }
    setNote("Deleted");
    await load();
  }

  async function finish(row: Recording) {
    setBusy(row.id);
    const response = await fetch(`/api/v1/recordings/${row.id}/finalize`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        endedAtEpochMs: Date.now(),
        durationMs: Math.max(0, Date.now() - row.startedAtEpochMs),
      }),
    });
    setBusy(null);
    if (!response.ok) {
      setNote("Could not finish the recording");
      return;
    }
    setNote("Recording finished");
    await load();
  }

  async function finishAllStuck() {
    const stuck = (rows ?? []).filter(isStuck);
    for (const row of stuck) await finish(row);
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

  const stuckCount = (rows ?? []).filter(isStuck).length;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
          <p className="text-sm text-zinc-500">Recordings on this machine.</p>
        </div>
        {stuckCount > 0 ? (
          <button type="button" className={ghost} onClick={() => void finishAllStuck()}>
            Finish {stuckCount} unfinished
          </button>
        ) : null}
      </div>
      {note ? <p className="text-xs text-teal-700 dark:text-teal-300">{note}</p> : null}
      {(rows ?? []).map((row) => (
        <article key={row.id} className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-3">
            {renaming === row.id ? (
              <form
                className="flex min-w-0 flex-1 gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void rename(row);
                }}
              >
                <input
                  autoFocus
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={200}
                  className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-zinc-700"
                />
                <button type="submit" className={ghost} disabled={busy === row.id}>Save</button>
                <button type="button" className={ghost} onClick={() => setRenaming(null)}>Cancel</button>
              </form>
            ) : (
              <Link href={`/r/${row.id}`} className="min-w-0 flex-1 truncate font-semibold hover:text-teal-700 dark:hover:text-teal-300">
                {row.title || row.page.url}
              </Link>
            )}
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${statusTone(row, isStuck(row))}`}>
              {isStuck(row) ? "unfinished" : row.status}
            </span>
          </div>
          <p className="mt-1 truncate text-xs text-zinc-500">{row.page.url}</p>
          <p className="mt-2 text-xs text-zinc-500">
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800 dark:bg-sky-950 dark:text-sky-200">{row.source}</span>
            <span className="ml-2 font-mono">{formatClock(row.durationMs)}</span>
            <span className="ml-2 font-mono">{row.counts.network} net</span>
            <span className="ml-2 font-mono">{row.counts.console} logs</span>
            <span className="ml-2 font-mono">{row.counts.actions} actions</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`/r/${row.id}`} className={ghost}>Open</Link>
            <button type="button" className={ghost} onClick={() => void copyLink(row)}>Share link</button>
            <button
              type="button"
              className={ghost}
              onClick={() => {
                setRenaming(row.id);
                setDraft(row.title || "");
              }}
            >
              Rename
            </button>
            {isStuck(row) ? (
              <button type="button" className={ghost} disabled={busy === row.id} onClick={() => void finish(row)}>
                Finish recording
              </button>
            ) : null}
            <button type="button" className={`${ghost} text-rose-700 hover:border-rose-300 dark:text-rose-300`} disabled={busy === row.id} onClick={() => void remove(row)}>
              Delete
            </button>
          </div>
        </article>
      ))}
      {rows?.length === 0 ? <p className="text-sm text-zinc-500">No recordings yet.</p> : null}
    </main>
  );
}

const ghost =
  "inline-flex h-7 items-center rounded-full border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-colors hover:border-teal-300 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200";

function statusTone(row: Recording, stuck: boolean): string {
  if (row.status === "ready") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
  if (row.status === "failed") return "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200";
  if (stuck) return "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200";
  return "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100";
}
