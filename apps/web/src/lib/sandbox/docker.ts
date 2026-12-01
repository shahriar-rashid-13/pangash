import Docker from "dockerode";
import { getConfig } from "../config";

function createDocker(): Docker {
  // dockerode picks //./pipe/docker_engine on Windows and /var/run/docker.sock on Unix.
  if (process.env.DOCKER_HOST) {
    return new Docker({ host: process.env.DOCKER_HOST });
  }
  return new Docker();
}

function parseMemoryBytes(value: string): number {
  const match = /^(\d+(?:\.\d+)?)(b|k|kb|m|mb|g|gb)?$/i.exec(value.trim());
  if (!match) return 1024 * 1024 * 1024;
  const amount = Number.parseFloat(match[1]);
  const unit = (match[2] ?? "b").toLowerCase();
  const mult =
    unit === "g" || unit === "gb"
      ? 1024 ** 3
      : unit === "m" || unit === "mb"
        ? 1024 ** 2
        : unit === "k" || unit === "kb"
          ? 1024
          : 1;
  return Math.floor(amount * mult);
}

export interface StartedSandbox {
  containerId: string;
  containerName: string;
  cdpPort: number;
}

export async function ensureChromiumImage(): Promise<string> {
  const docker = createDocker();
  const image = getConfig().chromiumImage;
  try {
    await docker.getImage(image).inspect();
    return image;
  } catch {
    throw new Error(
      `Docker image ${image} not found. Run: docker compose build && docker tag "$(docker compose images -q chromium)" ${image}  (or: docker compose up -d --build)`,
    );
  }
}

export async function startSessionContainer(opts: {
  sessionId: string;
  targetUrl: string;
  cdpPort: number;
}): Promise<StartedSandbox> {
  const config = getConfig();
  const docker = createDocker();
  const image = await ensureChromiumImage();
  const containerName = `pangash-session-${opts.sessionId}`.slice(0, 63);

  // Remove any leftover container with the same name.
  try {
    const existing = docker.getContainer(containerName);
    await existing.remove({ force: true });
  } catch {
    // ignore missing
  }

  const container = await docker.createContainer({
    Image: image,
    name: containerName,
    Cmd: [opts.targetUrl],
    Env: [
      "CDP_PORT=9222",
      "INTERNAL_CDP_PORT=9223",
      `USER_DATA_DIR=/tmp/pangash-chromium-profile-${opts.sessionId}`,
    ],
    ExposedPorts: {
      "9222/tcp": {},
    },
    HostConfig: {
      PortBindings: {
        "9222/tcp": [{ HostIp: "127.0.0.1", HostPort: String(opts.cdpPort) }],
      },
      // Reach Next.js (or other host services) from inside the sandbox.
      ExtraHosts: ["host.docker.internal:host-gateway"],
      Memory: parseMemoryBytes(config.maxMemory),
      NanoCpus: Math.floor(config.maxCpu * 1e9),
      ShmSize: 256 * 1024 * 1024,
      AutoRemove: false,
    },
    Labels: {
      "pangash.session": opts.sessionId,
      "pangash.role": "session-sandbox",
    },
  });

  await container.start();

  return {
    containerId: container.id,
    containerName,
    cdpPort: opts.cdpPort,
  };
}

export async function stopSessionContainer(containerId: string): Promise<void> {
  const docker = createDocker();
  const container = docker.getContainer(containerId);
  try {
    await container.stop({ t: 5 });
  } catch {
    // already stopped
  }
  try {
    await container.remove({ force: true });
  } catch {
    // already removed
  }
}

export async function waitForCdp(cdpPort: number, timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      if (res.ok) {
        const body = (await res.json()) as { Browser?: string };
        if (body.Browser) return;
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`CDP not ready on port ${cdpPort}: ${lastError}`);
}
