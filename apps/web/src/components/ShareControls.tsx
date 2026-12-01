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
    <section className="space-y-3 border-t border-zinc-200 pt-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-medium">Share links</h2>
        <button
          type="button"
          disabled={busy}
          onClick={() => void createShare()}
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
        >
          Create 7-day link
        </button>
      </div>
      {lastUrl ? (
        <p className="break-all font-mono text-xs text-zinc-700">
          New link:{" "}
          <a href={lastUrl} className="underline underline-offset-2" target="_blank" rel="noreferrer">
            {lastUrl}
          </a>
        </p>
      ) : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <ul className="space-y-2 text-sm">
        {shares.length === 0 ? (
          <li className="text-zinc-500">No share links yet.</li>
        ) : (
          shares.map((share) => {
            const active = !share.revokedAt && (!share.expiresAt || Date.parse(share.expiresAt) > Date.now());
            return (
              <li
                key={share.token}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 py-2"
              >
                <div>
                  <a
                    href={`/share/${share.token}`}
                    className="font-mono text-xs underline underline-offset-2"
                  >
                    /share/{share.token}
                  </a>
                  <p className="mt-1 text-xs text-zinc-500">
                    {active ? "active" : share.revokedAt ? "revoked" : "expired"}
                    {share.expiresAt ? ` · expires ${new Date(share.expiresAt).toLocaleString()}` : ""}
                  </p>
                </div>
                {active ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void revoke(share.token)}
                    className="rounded-md border border-zinc-300 px-2 py-1 text-xs disabled:opacity-40"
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
