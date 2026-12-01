"use client";

import { useEffect, useState } from "react";

/**
 * Deterministic failing page for Phase 1 capture smoke.
 * Emits a console error and triggers a failing network request.
 */
export default function FailFixturePage() {
  const [status, setStatus] = useState("booting");

  useEffect(() => {
    console.error("Pangash fixture: intentional console error");
    console.warn("Pangash fixture: intentional warning");

    void (async () => {
      try {
        const res = await fetch("/api/fixtures/missing-resource");
        setStatus(`fetch status ${res.status}`);
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "fetch failed");
      }
    })();
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Fixture: failing page</h1>
      <p className="text-zinc-600">
        This page logs a console error and requests a missing API resource so capture
        can record console + network evidence.
      </p>
      <p className="font-mono text-sm text-zinc-800">Status: {status}</p>
    </main>
  );
}
