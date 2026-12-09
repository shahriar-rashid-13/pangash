import type {
  CompleteAssetRequest,
  CompleteAssetResponse,
  CreateRecordingRequest,
  CreateRecordingResponse,
  EventBatch,
  EventBatchResponse,
  FinalizeRecordingRequest,
  InitAssetRequest,
  InitAssetResponse,
  Recording,
} from "@pangash/schema";

export interface IngestClientOptions {
  baseUrl: string;
  ingestKey: string;
  fetch?: typeof fetch;
}

export interface IngestClient {
  createRecording(body: CreateRecordingRequest): Promise<CreateRecordingResponse>;
  postEvents(recordingId: string, batch: EventBatch): Promise<EventBatchResponse>;
  initAsset(recordingId: string, body: InitAssetRequest): Promise<InitAssetResponse>;
  uploadToSignedUrl(
    url: string,
    body: Blob | Uint8Array | ReadableStream<Uint8Array>,
    headers?: Record<string, string>,
  ): Promise<void>;
  completeAsset(recordingId: string, assetId: string, body: CompleteAssetRequest): Promise<CompleteAssetResponse>;
  finalize(recordingId: string, body: FinalizeRecordingRequest): Promise<Recording>;
}

/** Error from the ingest API. `status` lets callers skip retries for permanent (4xx) failures. */
export class IngestHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "IngestHttpError";
  }
}

/** 4xx means the request itself is wrong, so retrying cannot help. 408 and 429 are transient. */
export function isPermanentIngestError(error: unknown): boolean {
  if (!(error instanceof IngestHttpError)) return false;
  return error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
}

export function resolveSignedUrl(baseUrl: string, url: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  return new URL(url, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).toString();
}

export function createIngestClient(options: IngestClientOptions): IngestClient {
  const fetchImpl = options.fetch ?? fetch;
  const baseUrl = options.baseUrl.replace(/\/$/, "");

  async function request<T>(path: string, body: unknown): Promise<T> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${options.ingestKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new IngestHttpError(`Ingest ${path} failed (${response.status}) ${detail.slice(0, 300)}`, response.status);
    }
    return (await response.json()) as T;
  }

  return {
    createRecording(body) {
      return request<CreateRecordingResponse>("/api/v1/recordings", body);
    },
    postEvents(recordingId, batch) {
      return request<EventBatchResponse>(`/api/v1/recordings/${recordingId}/events`, batch);
    },
    initAsset(recordingId, body) {
      return request<InitAssetResponse>(`/api/v1/recordings/${recordingId}/assets`, body);
    },
    async uploadToSignedUrl(url, body, headers = {}) {
      const target = resolveSignedUrl(baseUrl, url);
      const init: RequestInit & { duplex?: "half" } = {
        method: "PUT",
        headers,
        body: body as BodyInit,
      };
      if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) init.duplex = "half";
      const response = await fetchImpl(target, init);
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new IngestHttpError(`Signed upload failed (${response.status}) ${detail.slice(0, 300)}`, response.status);
      }
    },
    completeAsset(recordingId, assetId, body) {
      return request<CompleteAssetResponse>(`/api/v1/recordings/${recordingId}/assets/${assetId}/complete`, body);
    },
    finalize(recordingId, body) {
      return request<Recording>(`/api/v1/recordings/${recordingId}/finalize`, body);
    },
  };
}
