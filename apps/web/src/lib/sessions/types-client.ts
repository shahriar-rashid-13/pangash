export type SessionStatus =
  | "created"
  | "starting"
  | "running"
  | "stopping"
  | "stopped"
  | "failed";

export interface ArtifactCounts {
  console: number;
  network: number;
  dom: number;
  screenshots: number;
}

export interface SessionPublic {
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
  artifacts: ArtifactCounts;
  sandboxViewUrl: string | null;
}
