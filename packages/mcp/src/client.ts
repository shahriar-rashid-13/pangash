export type PangashClientOptions = {
  baseUrl?: string;
  token?: string;
};

export type Recording = {
  id: string;
  title?: string;
  status?: string;
  source?: string;
  kind?: string;
  createdAt?: string;
  startedAtEpochMs?: number;
  endedAtEpochMs?: number;
  durationMs?: number;
  page?: { url?: string; title?: string };
  device?: Record<string, unknown>;
  sandbox?: Record<string, unknown>;
  extension?: Record<string, unknown>;
  counts?: Record<string, number>;
  metadata?: Record<string, unknown>;
  video?: unknown;
  screenshots?: Array<{
    id: string;
    t?: number;
    asset?: { url?: string; key?: string };
    label?: string;
  }>;
  commentCount?: number;
};

export type PangashEvent = {
  seq: number;
  t: number;
  type: string;
  [key: string]: unknown;
};

export type EventsPage = {
  events: PangashEvent[];
  total: number;
  nextAfterSeq: number | null;
};

export class PangashClient {
  readonly baseUrl: string;
  readonly token: string;

  constructor(opts: PangashClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? process.env.PANGASH_URL ?? process.env.PANGASH_API_BASE ?? "http://localhost:3847").replace(
      /\/$/,
      "",
    );
    this.token = opts.token ?? process.env.PANGASH_TOKEN ?? process.env.MCP_TOKEN ?? "";
  }

  private headers(extra?: HeadersInit): Headers {
    const headers = new Headers(extra);
    if (this.token) headers.set("authorization", `Bearer ${this.token}`);
    return headers;
  }

  async getJson<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const res = await fetch(url, { ...init, headers: this.headers(init?.headers) });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Pangash API ${res.status} for ${path}: ${text.slice(0, 400)}`);
    }
    return (await res.json()) as T;
  }

  getRecording(id: string) {
    return this.getJson<Recording>(`/api/v1/recordings/${encodeURIComponent(id)}`);
  }

  listRecordings(limit = 30) {
    return this.getJson<{ recordings: Recording[]; nextBefore: string | null }>(
      `/api/v1/recordings?limit=${Math.min(100, Math.max(1, limit))}`,
    );
  }

  getEvents(
    id: string,
    query: {
      types?: string[];
      after?: number;
      limit?: number;
      tFrom?: number;
      tTo?: number;
      q?: string;
    } = {},
  ) {
    const params = new URLSearchParams();
    if (query.types?.length) params.set("types", query.types.join(","));
    if (query.after != null) params.set("after", String(query.after));
    if (query.limit != null) params.set("limit", String(query.limit));
    if (query.tFrom != null) params.set("tFrom", String(query.tFrom));
    if (query.tTo != null) params.set("tTo", String(query.tTo));
    if (query.q) params.set("q", query.q);
    const qs = params.toString();
    return this.getJson<EventsPage>(`/api/v1/recordings/${encodeURIComponent(id)}/events${qs ? `?${qs}` : ""}`);
  }

  async getEventBody(id: string, seq: number, which: "request" | "response" = "response") {
    const path = `/api/v1/recordings/${encodeURIComponent(id)}/events/${seq}/body?which=${which}`;
    const res = await fetch(`${this.baseUrl}${path}`, { headers: this.headers() });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Pangash API ${res.status} for ${path}: ${text.slice(0, 400)}`);
    }
    const contentType = res.headers.get("content-type") ?? "application/octet-stream";
    if (contentType.includes("application/json")) {
      return { contentType, json: await res.json() };
    }
    const text = await res.text();
    return { contentType, text: text.slice(0, 64_000) };
  }

  async fetchBytes(urlOrPath: string, maxBytes = 1_500_000): Promise<{ bytes: Uint8Array; contentType: string }> {
    const url = urlOrPath.startsWith("http") ? urlOrPath : `${this.baseUrl}${urlOrPath.startsWith("/") ? urlOrPath : `/${urlOrPath}`}`;
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
    const contentType = res.headers.get("content-type") ?? "application/octet-stream";
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`Asset too large (${buf.byteLength} bytes > ${maxBytes})`);
    }
    return { bytes: buf, contentType };
  }
}

export function createClient(opts?: PangashClientOptions) {
  return new PangashClient(opts);
}
