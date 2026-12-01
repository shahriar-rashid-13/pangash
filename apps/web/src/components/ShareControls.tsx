"use client";

import { useCallback, useEffect, useState } from "react";

interface ShareRow {
  token: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export function ShareControls({ sessionId }: { sessionId: string }) {
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUrl, setLastUrl] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/sessions/${sessionId}/share`);
    if (!res.ok) return;
    const body = (await res.json()) as { shares: ShareRow[] };
    setShares(body.shares);
  }, [sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function createShare() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiresInSec: 60 * 60 * 24 * 7 }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Create share failed");
      const absolute = `${window.location.origin}${body.url}`;
      setLastUrl(absolute);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(token: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/share/${token}/revoke`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Revoke failed");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 border-t border-zinc-200 pt-6 dark:border-zinc-800">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-medium text-zinc-950 dark:text-zinc-50">
          Share links
        </h2>
        <button
          type="button"
          disabled={busy}
          onClick={() => void createShare()}
          className="cursor-pointer rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
        >
          Create 7-day link
        </button>
      </div>
      {lastUrl ? (
        <p className="break-all font-mono text-xs text-zinc-700 dark:text-zinc-300">
          New link:{" "}
          <a
            href={lastUrl}
            className="text-zinc-950 underline underline-offset-2 dark:text-zinc-100"
            target="_blank"
            rel="noreferrer"
          >
            {lastUrl}
          </a>
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : null}
      <ul className="space-y-2 text-sm">
        {shares.length === 0 ? (
          <li className="text-zinc-500 dark:text-zinc-400">No share links yet.</li>
        ) : (
          shares.map((share) => {
            const active =
              !share.revokedAt &&
              (!share.expiresAt || Date.parse(share.expiresAt) > Date.now());
            return (
              <li
                key={share.token}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 py-2 dark:border-zinc-800"
              >
                <div>
                  <a
                    href={`/share/${share.token}`}
                    className="font-mono text-xs text-zinc-900 underline underline-offset-2 dark:text-zinc-100"
                  >
                    /share/{share.token}
                  </a>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {active ? "active" : share.revokedAt ? "revoked" : "expired"}
                    {share.expiresAt
                      ? ` · expires ${new Date(share.expiresAt).toLocaleString()}`
                      : ""}
                  </p>
                </div>
                {active ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void revoke(share.token)}
                    className="cursor-pointer rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
}
