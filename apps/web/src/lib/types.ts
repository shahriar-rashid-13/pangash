export type SessionStatus =
  | "created"
  | "starting"
  | "running"
  | "stopping"
  | "stopped"
  | "failed";

export type ArtifactKind = "console" | "network" | "dom" | "screenshot";

export interface ArtifactCounts {
  console: number;
  network: number;
  dom: number;
  screenshots: number;
}

export interface SessionRecord {
  id: string;
  title: string;
  targetUrl: string;
  status: SessionStatus;
  containerId: string | null;
  containerName: string | null;
  cdpPort: number | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  stoppedAt: string | null;
  expiresAt: string | null;
}

export interface SessionPublic extends SessionRecord {
  artifacts: ArtifactCounts;
  sandboxViewUrl: string | null;
}

export interface ConsoleArtifact {
  id: string;
  ts: string;
  level: string;
  text: string;
  url?: string;
  lineNumber?: number;
  source?: string;
}

export interface NetworkArtifact {
  id: string;
  ts: string;
  phase: "request" | "response" | "loadingFailed";
  requestId: string;
  method?: string;
  url?: string;
  status?: number;
  mimeType?: string;
  errorText?: string;
  headers?: Record<string, string>;
}

export interface DomArtifactMeta {
  id: string;
  ts: string;
  path: string;
  nodeCount: number;
}

export interface ScreenshotArtifactMeta {
  id: string;
  ts: string;
  path: string;
  label: string;
}
