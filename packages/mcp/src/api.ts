const DEFAULT_BASE = "http://127.0.0.1:3847";

export function apiBase(): string {
  return (process.env.PANGASH_API_BASE ?? DEFAULT_BASE).replace(/\/$/, "");
}

async function getJson<T>(path: string): Promise<T> {
  const url = `${apiBase()}${path}`;
  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Pangash API ${res.status} for ${path}: ${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export interface SessionListItem {
  id: string;
  title: string;
  targetUrl: string;
  status: string;
  createdAt: string;
  artifacts: {
    console: number;
    network: number;
    dom: number;
    screenshots: number;
  };
}

export function listSessions() {
  return getJson<{ sessions: SessionListItem[] }>("/api/sessions");
}

export function getSession(id: string) {
  return getJson<{ session: SessionListItem }>(`/api/sessions/${id}`);
}

export function getArtifacts(id: string) {
  return getJson<{
    counts: SessionListItem["artifacts"];
    console: unknown[];
    network: unknown[];
    dom: unknown[];
    screenshots: unknown[];
  }>(`/api/sessions/${id}/artifacts`);
}

export function getSummary(id: string) {
  return getJson<{
    summary: {
      sessionId: string;
      title: string;
      targetUrl: string;
      status: string;
      headline: string;
      errors: unknown[];
      failedRequests: unknown[];
      counts: SessionListItem["artifacts"];
    };
  }>(`/api/sessions/${id}/summary`);
}
