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
      <main className="mx-auto flex w-full max-w-md flex-col gap-3 px-6 py-10">
        <h1 className="text-2xl font-semibold">Unlock library</h1>
        <input value={passphrase} onChange={(event) => setPassphrase(event.target.value)} type="password" className="rounded border px-3 py-2" />
        <button type="button" className="rounded bg-zinc-900 px-3 py-2 text-white" onClick={() => void unlock()}>
          Unlock
        </button>
        {error ? <p>{error}</p> : null}
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-10">
      <h1 className="text-2xl font-semibold">Library</h1>
      {(rows ?? []).map((row) => (
        <a key={row.id} href={`/r/${row.id}`} className="rounded border px-3 py-2">
          <strong>{row.title}</strong>
          <span className="ml-2 text-sm text-zinc-500">{row.source} · {row.status}</span>
        </a>
      ))}
      {rows?.length === 0 ? <p>No recordings yet.</p> : null}
    </main>
  );
}
