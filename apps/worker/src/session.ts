import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { nanoid } from "nanoid";
import {
  LIMITS,
  SCHEMA_VERSION,
  createClockAnchor,
  type ClockAnchor,
  type CreateSandboxSessionRequest,
  type DeviceInfo,
  type SandboxClientMsg,
  type SandboxServerMsg,
  type SandboxSessionStatus,
} from "@pangash/schema";
import { createCdpNormalizer, createEventSink, createIngestClient, type IngestClient } from "@pangash/capture-core";
import { readCgroupSample } from "./cgroup";
import { startEgressProxy, type EgressProxy } from "./egress/proxy";
import { decideTarget } from "./egress/policy";
import { clampDuration, sandboxInfo, type WorkerEnv } from "./env";
import { idleExceeded, memoryPressure, timeCapReached } from "./limits";
import { mintWsToken } from "./token";

const require = createRequire(import.meta.url);

const KEY_CODE: Record<string, number> = {
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Escape: 27,
  Delete: 46,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
};

export interface LiveSocket {
  bufferedAmount: number;
  send: (data: string | Buffer) => void;
  readyState: number;
}

export interface StartedSession {
  sessionId: string;
  recordingId: string;
  shareUrl: string;
  editToken: string;
  wsUrl: string;
}

type Log = (fields: Record<string, unknown>, message: string) => void;

interface CdpClient {
  send: (method: string, params?: Record<string, unknown>, sessionId?: string) => Promise<Record<string, unknown>>;
  on: (event: string, listener: (message: { method?: string; params?: unknown }) => void) => void;
  close: () => Promise<void>;
}

export class SandboxSession {
  readonly sessionId = nanoid(16);
  state: SandboxSessionStatus["state"] = "starting";
  recordingId = "";
  shareUrl = "";
  editToken = "";
  error?: string;
  private readonly sockets = new Set<LiveSocket>();
  private readonly startedAt = Date.now();
  private lastActivity = Date.now();
  private clock?: ClockAnchor;
  private ingest?: IngestClient;
  private normalizer?: ReturnType<typeof createCdpNormalizer>;
  private sink?: ReturnType<typeof createEventSink>;
  private proxy?: EgressProxy;
  private browser?: ChildProcess;
  private cdp?: CdpClient;
  private ffmpeg?: ChildProcess;
  private videoTimer?: ReturnType<typeof setInterval>;
  private watchTimer?: ReturnType<typeof setInterval>;
  private lastJpeg?: Buffer;
  private poster?: Buffer;
  private startOffsetMs = 0;
  private width: number;
  private height: number;
  private profileDir = "";
  private videoPath = "";
  private readonly buffer: Array<{ method: string; params: unknown }> = [];
  private opened = false;
  private stopping = false;
  private deviceInfo?: DeviceInfo;
  private lastResourceAt = 0;
  private highSince: number | null = null;
  private readonly ready: Promise<void>;
  private markReady!: () => void;
  private failReady!: (error: Error) => void;

  constructor(
    private readonly env: WorkerEnv,
    private readonly request: CreateSandboxSessionRequest,
    private readonly log: Log,
  ) {
    this.width = request.viewport?.width ?? 1280;
    this.height = request.viewport?.height ?? 720;
    this.ready = new Promise((resolve, reject) => {
      this.markReady = resolve;
      this.failReady = reject;
    });
  }

  token(now = Date.now()): string {
    return mintWsToken(this.env.workerSecret, this.sessionId, now);
  }

  status(): SandboxSessionStatus {
    const origin = this.clock?.startedAtEpochMs ?? this.startedAt;
    return {
      sessionId: this.sessionId,
      recordingId: this.recordingId,
      state: this.state,
      elapsedMs: Math.max(0, Date.now() - origin),
      error: this.error,
    };
  }

  async waitUntilReady(timeoutMs = 90_000): Promise<void> {
    await Promise.race([
      this.ready,
      new Promise<void>((_, reject) => setTimeout(() => reject(new Error("Browser did not start")), timeoutMs)),
    ]);
  }

  async start(): Promise<void> {
    const target = new URL(this.request.targetUrl);
    if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error("Only http(s) targets are allowed");
    this.profileDir = `/tmp/pangash-${this.sessionId}`;
    if (process.platform === "win32") this.profileDir = `${process.env.TEMP ?? "."}\\pangash-${this.sessionId}`;
    this.videoPath = `${this.profileDir}/video.mp4`;
    await mkdir(this.profileDir, { recursive: true });
    this.proxy = await startEgressProxy({ mode: this.env.egress, allowlist: this.env.allowlist });
    const port = 9300 + Math.floor(Math.random() * 500);
    this.browser = spawn(
      this.env.chromiumPath,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--hide-scrollbars",
        `--remote-debugging-port=${port}`,
        "--remote-debugging-address=127.0.0.1",
        `--user-data-dir=${this.profileDir}/profile`,
        `--window-size=${this.width},${this.height}`,
        `--proxy-server=http://127.0.0.1:${this.proxy.port}`,
        "--no-first-run",
        "--disable-extensions",
        "--deny-permission-prompts",
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    this.browser.on("exit", () => {
      if (!this.stopping && this.state === "recording") void this.stop("browser-exited");
    });
    await waitForCdp(port);
    const CDP = (await import("chrome-remote-interface")).default as (options: { host: string; port: number }) => Promise<CdpClient>;
    this.cdp = await CDP({ host: "127.0.0.1", port });
    this.cdp.on("event", (message) => {
      if (!message.method) return;
      if (message.method === "Page.screencastFrame") {
        void this.onFrame(message.params);
        return;
      }
      if (message.method === "Fetch.requestPaused") {
        void this.onFetch(message.params);
        return;
      }
      if (!this.normalizer) this.buffer.push({ method: message.method, params: message.params });
      else this.normalizer.handle(message.method, message.params);
    });
    await this.cdp.send("Page.enable");
    await this.cdp.send("Network.enable");
    await this.cdp.send("Runtime.enable");
    await this.cdp.send("Log.enable");
    await this.cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    await this.cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    await this.cdp.send("Runtime.addBinding", { name: "__pangashEmit" });
    const script = await readFile(require.resolve("@pangash/capture-core/action-recorder.iife.js"), "utf8");
    await this.cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: script });
    await this.cdp.send("Emulation.setDeviceMetricsOverride", {
      width: this.width,
      height: this.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await this.cdp.send("Browser.setDownloadBehavior", { behavior: "deny" }).catch(() => undefined);
    await this.cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 60,
      maxWidth: Math.min(this.width, 1280),
      maxHeight: Math.min(this.height, 720),
      everyNthFrame: 1,
    });
    this.ffmpeg = spawn(
      this.env.ffmpegPath,
      ["-y", "-f", "image2pipe", "-framerate", "15", "-c:v", "mjpeg", "-i", "pipe:0", "-an", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", this.videoPath],
      { stdio: ["pipe", "ignore", "ignore"] },
    );
    this.ffmpeg.stdin?.on("error", () => undefined);
    this.ffmpeg.on("error", () => undefined);
    this.videoTimer = setInterval(() => {
      const stdin = this.ffmpeg?.stdin;
      if (!this.lastJpeg || !stdin || stdin.destroyed || !stdin.writable) return;
      try {
        stdin.write(this.lastJpeg);
      } catch {
        /* ffmpeg already closed the pipe */
      }
      this.broadcastFrame();
    }, 1000 / 15);
    this.deviceInfo = await this.readDevice();
    await this.cdp.send("Page.navigate", { url: target.toString() });
    this.watchTimer = setInterval(() => void this.watch(), 1000);
  }

  attach(socket: LiveSocket): void {
    this.sockets.add(socket);
    this.lastActivity = Date.now();
    this.send(socket, { type: "status", state: this.state, recordingId: this.recordingId, shareUrl: this.shareUrl || undefined });
    this.send(socket, { type: "frame-meta", width: this.width, height: this.height });
  }

  detach(socket: LiveSocket): void {
    this.sockets.delete(socket);
  }

  async onClient(message: SandboxClientMsg): Promise<void> {
    this.lastActivity = Date.now();
    if (!this.cdp) return;
    if (message.type === "ping") {
      this.broadcast({ type: "pong" });
      return;
    }
    if (message.type === "stop") {
      await this.stop("user");
      return;
    }
    if (message.type === "marker" && this.sink && this.clock) {
      this.sink.emit({ type: "marker", t: this.clock.now(), label: message.label, actor: "user" });
      return;
    }
    if (message.type === "mouse") {
      const button = message.button === 1 ? "middle" : message.button === 2 ? "right" : "left";
      const type = message.kind === "move" ? "mouseMoved" : message.kind === "down" ? "mousePressed" : message.kind === "up" ? "mouseReleased" : "mouseWheel";
      await this.cdp.send("Input.dispatchMouseEvent", {
        type,
        x: message.x,
        y: message.y,
        button: message.kind === "move" || message.kind === "wheel" ? "none" : button,
        clickCount: message.clickCount ?? (message.kind === "down" ? 1 : 0),
        deltaX: message.deltaX,
        deltaY: message.deltaY,
        modifiers: message.modifiers,
      });
      return;
    }
    if (message.type === "key") {
      const shortcut = (message.modifiers ?? 0) & 7;
      if (message.kind === "down" && message.text && !shortcut) {
        await this.cdp.send("Input.insertText", { text: message.text });
        return;
      }
      const code = KEY_CODE[message.key] ?? 0;
      await this.cdp.send("Input.dispatchKeyEvent", {
        type: message.kind === "down" ? "keyDown" : "keyUp",
        key: message.key,
        code: message.code,
        windowsVirtualKeyCode: code,
        nativeVirtualKeyCode: code,
        modifiers: message.modifiers,
      });
      return;
    }
    if (message.type === "text") {
      await this.cdp.send("Input.insertText", { text: message.text });
      return;
    }
    if (message.type === "navigate") {
      const next = safeHttp(message.url);
      if (!next) return;
      await this.cdp.send("Page.navigate", { url: next });
      return;
    }
    if (message.type === "history") {
      if (message.direction === "reload") {
        await this.cdp.send("Page.reload", {});
        return;
      }
      const history = await this.cdp.send("Page.getNavigationHistory");
      const entries = (history.entries as Array<{ id: number }> | undefined) ?? [];
      const index = Number(history.currentIndex ?? 0) + (message.direction === "back" ? -1 : 1);
      const entry = entries[index];
      if (entry) await this.cdp.send("Page.navigateToHistoryEntry", { entryId: entry.id });
      return;
    }
    if (message.type === "resize") {
      this.width = Math.max(320, Math.min(1280, Math.round(message.width)));
      this.height = Math.max(240, Math.min(720, Math.round(message.height)));
      await this.cdp.send("Emulation.setDeviceMetricsOverride", {
        width: this.width,
        height: this.height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      this.broadcast({ type: "frame-meta", width: this.width, height: this.height });
    }
  }

  async stop(reason: string): Promise<SandboxSessionStatus> {
    if (this.stopping || this.state === "ready" || this.state === "failed") return this.status();
    this.stopping = true;
    this.state = "stopping";
    this.broadcast({ type: "status", state: this.state, recordingId: this.recordingId, shareUrl: this.shareUrl || undefined });
    this.log({ sessionId: this.sessionId, reason }, "session stop");
    let failed = !this.recordingId;
    try {
      if (this.clock && this.sink && (reason === "time" || reason === "memory")) {
        this.sink.emit({
          type: "error",
          t: this.clock.now(),
          source: "sandbox-limit",
          message: reason === "time" ? "Time cap reached" : "Memory cap reached",
          fatal: true,
        });
      }
      await within(this.normalizer?.close() ?? Promise.resolve(), 12_000).catch((error: unknown) => {
        this.log({ sessionId: this.sessionId, error: error instanceof Error ? error.message : "close failed" }, "capture close timed out");
      });
      await this.finishMedia();
      if (this.ingest && this.recordingId && this.clock) await this.publishMedia();
      if (this.ingest && this.recordingId && this.clock) {
        await this.ingest.finalize(this.recordingId, {
          endedAtEpochMs: Date.now(),
          durationMs: this.clock.now(),
        });
      }
    } catch (error) {
      failed = true;
      this.error = error instanceof Error ? error.message : "stop failed";
      this.log({ sessionId: this.sessionId, error: this.error }, "session stop failed");
    } finally {
      await this.teardown();
      this.state = failed ? "failed" : "ready";
      this.broadcast({ type: "status", state: this.state, recordingId: this.recordingId, shareUrl: this.shareUrl || undefined });
    }
    return this.status();
  }

  private async onFrame(params: unknown) {
    const frame = params as { data?: string; sessionId?: number; metadata?: { deviceWidth?: number; deviceHeight?: number } };
    if (this.cdp && frame.sessionId !== undefined) {
      await this.cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => undefined);
    }
    if (!frame.data) return;
    const jpeg = Buffer.from(frame.data, "base64");
    this.lastJpeg = jpeg;
    this.poster ??= jpeg;
    if (!this.opened) {
      this.opened = true;
      const t0 = Date.now();
      this.clock = createClockAnchor(t0);
      this.startOffsetMs = 0;
      try {
        await this.openRecording(this.deviceInfo ?? (await this.readDevice()));
        this.markReady();
      } catch (error) {
        this.error = error instanceof Error ? error.message : "recording failed";
        this.state = "failed";
        this.failReady(error instanceof Error ? error : new Error(this.error));
        return;
      }
    }
  }

  private broadcastFrame() {
    if (!this.lastJpeg) return;
    const packet = Buffer.alloc(5 + this.lastJpeg.length);
    packet[0] = 0x01;
    packet.writeUInt32BE(Math.max(0, this.clock?.now() ?? 0), 1);
    this.lastJpeg.copy(packet, 5);
    for (const socket of this.sockets) {
      if (socket.bufferedAmount > 1_000_000 || socket.readyState !== 1) continue;
      socket.send(packet);
    }
  }

  private async openRecording(device: DeviceInfo) {
    if (!this.clock) return;
    this.ingest = createIngestClient({ baseUrl: this.env.webUrlInternal, ingestKey: this.env.ingestKey });
    const duration = clampDuration(this.request.maxDurationSec);
    const created = await this.ingest.createRecording({
      schemaVersion: SCHEMA_VERSION,
      kind: "video",
      source: "sandbox",
      title: this.request.title || this.request.targetUrl,
      startedAtEpochMs: this.clock.startedAtEpochMs,
      page: { url: this.request.targetUrl, title: this.request.title },
      device,
      sandbox: sandboxInfo(this.request.targetUrl, this.env, duration),
    });
    this.recordingId = created.id;
    this.shareUrl = created.shareUrl || `${this.env.publicWebUrl}/r/${created.id}`;
    this.editToken = created.editToken;
    this.sink = createEventSink({
      ingest: this.ingest,
      clock: this.clock,
      recordingId: created.id,
      onError: (error) => this.log({ sessionId: this.sessionId, error: String(error) }, "ingest error"),
    });
    this.normalizer = createCdpNormalizer({
      clock: this.clock,
      transport: {
        send: async <T>(method: string, params?: Record<string, unknown>): Promise<T> => {
          if (!this.cdp) throw new Error("CDP closed");
          return await Promise.race([
            this.cdp.send(method, params) as Promise<T>,
            new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`CDP timeout ${method}`)), 8_000)),
          ]);
        },
      },
      sink: this.sink,
      options: { captureBodies: true, captureInputValues: "safe", redactHeaders: [], redactQueryParams: [] },
      skipMainFrameNavigations: 1,
    });
    for (const message of this.buffer) this.normalizer.handle(message.method, message.params);
    this.buffer.length = 0;
    this.sink.emit({
      type: "navigation",
      t: 0,
      url: this.request.targetUrl,
      navigationType: "load",
      isMainFrame: true,
      initiator: "user",
    });
    this.state = "recording";
    this.broadcast({ type: "status", state: "recording", recordingId: this.recordingId, shareUrl: this.shareUrl });
    this.broadcast({ type: "page", url: this.request.targetUrl, title: this.request.title });
  }

  private async readDevice(): Promise<DeviceInfo> {
    const fallback: DeviceInfo = {
      userAgent: "Chromium",
      browser: { name: "Chromium", version: "0" },
      os: { name: "Linux" },
      viewport: { width: this.width, height: this.height, dpr: 1 },
      language: "en-US",
      timezone: "UTC",
      colorScheme: "light",
    };
    if (!this.cdp) return fallback;
    try {
      const result = await this.cdp.send("Runtime.evaluate", {
        expression: `JSON.stringify({ userAgent: navigator.userAgent, language: navigator.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1, screenWidth: screen.width, screenHeight: screen.height, hardware: navigator.hardwareConcurrency || 0, touch: navigator.maxTouchPoints > 0, dark: matchMedia("(prefers-color-scheme: dark)").matches })`,
        returnByValue: true,
      });
      const value = (result.result as { value?: string } | undefined)?.value;
      if (!value) return fallback;
      const parsed = JSON.parse(value) as {
        userAgent: string;
        language: string;
        timezone: string;
        width: number;
        height: number;
        dpr: number;
        screenWidth: number;
        screenHeight: number;
        hardware: number;
        touch: boolean;
        dark: boolean;
      };
      const version = /Chrome\/([\d.]+)/.exec(parsed.userAgent)?.[1] ?? "0";
      return {
        userAgent: parsed.userAgent,
        browser: { name: "Chromium", version },
        os: { name: "Linux" },
        viewport: { width: parsed.width || this.width, height: parsed.height || this.height, dpr: parsed.dpr || 1 },
        screen: { width: parsed.screenWidth, height: parsed.screenHeight },
        language: parsed.language,
        timezone: parsed.timezone,
        colorScheme: parsed.dark ? "dark" : "light",
        touch: parsed.touch,
        hardwareConcurrency: parsed.hardware || undefined,
      };
    } catch {
      return fallback;
    }
  }

  private async watch() {
    if (this.stopping || !this.clock || !this.sink) return;
    const sample = readCgroupSample();
    const elapsed = this.clock.now();
    const maxDurationSec = clampDuration(this.request.maxDurationSec);
    if (Date.now() - this.lastResourceAt >= 2000) {
      this.lastResourceAt = Date.now();
      this.sink.emit({
        type: "resource",
        t: elapsed,
        cpuPercent: sample.cpuPercent,
        memoryMb: sample.memoryMb,
        memoryLimitMb: sample.memoryLimitMb,
        pids: sample.pids,
      });
    }
    this.broadcast({
      type: "stats",
      cpuPercent: sample.cpuPercent,
      memoryMb: sample.memoryMb,
      memoryLimitMb: sample.memoryLimitMb,
      elapsedMs: elapsed,
      maxDurationSec,
    });
    const pressure = memoryPressure({
      memoryMb: sample.memoryMb,
      memoryLimitMb: sample.memoryLimitMb,
      highSinceMs: this.highSince,
      nowMs: Date.now(),
    });
    this.highSince = pressure.highSinceMs;
    if (pressure.tripped) {
      await this.stop("memory");
      return;
    }
    if (timeCapReached(elapsed, maxDurationSec)) {
      await this.stop("time");
      return;
    }
    if (idleExceeded(this.lastActivity, Date.now())) await this.stop("idle");
  }

  private async onFetch(params: unknown) {
    const paused = params as { requestId?: string; request?: { url?: string } };
    if (!this.cdp || !paused.requestId) return;
    const url = paused.request?.url ?? "";
    let block = false;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") block = true;
      else {
        const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
        const decision = decideTarget({
          host: parsed.hostname,
          port,
          resolvedIps: [],
          mode: this.env.egress,
          allowlist: this.env.allowlist,
        });
        if (!decision.allow && decision.reason !== "no-address") block = true;
      }
    } catch {
      block = true;
    }
    if (block) await this.cdp.send("Fetch.failRequest", { requestId: paused.requestId, errorReason: "BlockedByClient" }).catch(() => undefined);
    else await this.cdp.send("Fetch.continueRequest", { requestId: paused.requestId }).catch(() => undefined);
  }

  private async finishMedia() {
    if (this.videoTimer) clearInterval(this.videoTimer);
    const stdin = this.ffmpeg?.stdin;
    if (stdin && !stdin.destroyed) stdin.end();
    if (this.ffmpeg) await onceExit(this.ffmpeg);
  }

  private async publishMedia() {
    if (!this.ingest || !this.clock) return;
    const file = await readFile(this.videoPath).catch(() => undefined);
    if (file && file.byteLength > 0) {
      let posterId: string | undefined;
      if (this.poster) {
        const poster = await this.putAsset("video-poster", "image/jpeg", this.poster);
        await this.ingest.completeAsset(this.recordingId, poster.assetId, { kind: "video-poster" });
        posterId = poster.assetId;
      }
      const video = await this.putAsset("video-segment", "video/mp4", file.subarray(0, LIMITS.maxVideoBytes));
      await this.ingest.completeAsset(this.recordingId, video.assetId, {
        kind: "video-segment",
        segment: {
          index: 0,
          mimeType: "video/mp4",
          startOffsetMs: this.startOffsetMs,
          durationMs: this.clock.now(),
          width: this.width,
          height: this.height,
          fps: 15,
          hasAudio: false,
          sizeBytes: file.byteLength,
          posterAssetId: posterId,
        },
      });
    }
    if (!this.cdp) return;
    const shot = await Promise.race([
      this.cdp.send("Page.captureScreenshot", { format: "png" }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 8_000)),
    ]).catch(() => undefined);
    const data = (shot?.data as string | undefined) ?? "";
    if (!data) return;
    const png = Buffer.from(data, "base64");
    const thumb = await jpegThumb(this.env.ffmpegPath, png, this.profileDir);
    let thumbId: string | undefined;
    if (thumb) {
      const thumbAsset = await this.putAsset("screenshot-thumb", "image/jpeg", thumb);
      thumbId = thumbAsset.assetId;
    }
    const screenshot = await this.putAsset("screenshot", "image/png", png);
    await this.ingest.completeAsset(this.recordingId, screenshot.assetId, {
      kind: "screenshot",
      screenshot: {
        t: this.clock.now(),
        kind: "viewport",
        mimeType: "image/png",
        width: this.width,
        height: this.height,
        dpr: 1,
        sizeBytes: png.byteLength,
        thumbAssetId: thumbId,
      },
    });
  }

  private async putAsset(kind: "video-segment" | "video-poster" | "screenshot" | "screenshot-thumb", contentType: string, bytes: Uint8Array) {
    if (!this.ingest) throw new Error("Ingest is not open");
    const init = await this.ingest.initAsset(this.recordingId, { kind, contentType, sizeBytes: bytes.byteLength });
    await this.ingest.uploadToSignedUrl(init.upload.url, bytes, init.upload.headers);
    return init;
  }

  private broadcast(message: SandboxServerMsg) {
    const payload = JSON.stringify(message);
    for (const socket of this.sockets) {
      if (socket.readyState === 1) socket.send(payload);
    }
  }

  private send(socket: LiveSocket, message: SandboxServerMsg) {
    if (socket.readyState === 1) socket.send(JSON.stringify(message));
  }

  private async teardown() {
    if (this.watchTimer) clearInterval(this.watchTimer);
    if (this.videoTimer) clearInterval(this.videoTimer);
    await this.cdp?.close().catch(() => undefined);
    this.browser?.kill("SIGKILL");
    await this.proxy?.close().catch(() => undefined);
    await rm(this.profileDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export class SessionRegistry {
  current?: SandboxSession;

  constructor(private readonly env: WorkerEnv, private readonly log: Log) {}

  async create(request: CreateSandboxSessionRequest): Promise<StartedSession> {
    if (this.current && (this.current.state === "starting" || this.current.state === "recording" || this.current.state === "stopping")) {
      throw Object.assign(new Error("A sandbox session is already running"), { statusCode: 409 });
    }
    const session = new SandboxSession(this.env, request, this.log);
    this.current = session;
    try {
      await session.start();
      await session.waitUntilReady();
    } catch (error) {
      await session.stop("start-failed").catch(() => undefined);
      throw error;
    }
    return {
      sessionId: session.sessionId,
      recordingId: session.recordingId,
      shareUrl: session.shareUrl,
      editToken: session.editToken,
      wsUrl: `${this.env.wsPublicUrl}/ws/${session.sessionId}?token=${encodeURIComponent(session.token())}`,
    };
  }
}

function safeHttp(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function waitForCdp(port: number) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return;
    } catch {
      /* chromium is still starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Chromium did not open a debugging port");
}

function within(work: Promise<unknown>, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("stop timed out")), timeoutMs);
    work.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function onceExit(child: ChildProcess, timeoutMs = 8_000): Promise<void> {
  if (child.exitCode !== null || child.signalCode) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function jpegThumb(ffmpeg: string, png: Buffer, dir: string): Promise<Buffer | undefined> {
  const source = `${dir}/shot.png`;
  const target = `${dir}/thumb.jpg`;
  await writeFile(source, png);
  await new Promise<void>((resolve) => {
    const child = spawn(ffmpeg, ["-y", "-i", source, "-vf", "scale=480:-1", target], { stdio: "ignore" });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 8_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  const info = await stat(target).catch(() => undefined);
  if (!info || info.size <= 0) return undefined;
  return readFile(target);
}
