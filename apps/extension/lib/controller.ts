import { createCdpNormalizer, createEventSink, createIngestClient } from "@pangash/capture-core";
import { DEFAULT_REDACTED_HEADERS, DEFAULT_REDACTED_QUERY_PARAMS, LIMITS, SCHEMA_VERSION, createClockAnchor, type ClockAnchor, type DeviceInfo } from "@pangash/schema";
import { deleteMedia, loadMedia } from "./media-store";
import { recordableReason } from "./policy";
import { readSettings, rememberRecording, type ExtensionSettings, type SavedRecording } from "./settings";

export type RecordMode = "video" | "screenshot" | "fullpage";

export interface RecordState {
  phase: "idle" | "recording" | "uploading" | "done" | "failed";
  startedAt?: number;
  recordingId?: string;
  shareUrl?: string;
  editToken?: string;
  error?: string;
  tabId?: number;
}

type Normalizer = ReturnType<typeof createCdpNormalizer>;
type Sink = ReturnType<typeof createEventSink>;

let state: RecordState = { phase: "idle" };
let clock: ClockAnchor | undefined;
let normalizer: Normalizer | undefined;
let sink: Sink | undefined;
let settings: ExtensionSettings | undefined;
let stopTimer: ReturnType<typeof setTimeout> | undefined;
let badgeTimer: ReturnType<typeof setInterval> | undefined;

export function currentState(): RecordState {
  return state;
}

export async function toggleRecording(): Promise<RecordState> {
  if (state.phase === "recording" || state.phase === "uploading") return stopRecording("user");
  return startRecording("video");
}

export async function resumeRecording(): Promise<void> {
  const stored = await chrome.storage.session.get("record");
  const saved = stored.record as RecordState | undefined;
  if (!saved || saved.phase !== "recording" || saved.tabId === undefined || !saved.recordingId || !saved.startedAt) return;
  settings = await readSettings();
  if (!settings.ingestKey) return;
  state = saved;
  clock = createClockAnchor(saved.startedAt);
  const ingest = createIngestClient({ baseUrl: settings.webUrl, ingestKey: settings.ingestKey });
  sink = createEventSink({ ingest, clock, recordingId: saved.recordingId, onError: (error) => rememberError(error) });
  normalizer = makeNormalizer(saved.tabId);
  await chrome.debugger.attach({ tabId: saved.tabId }, "1.3").catch(() => undefined);
  await paintBadge();
}

export async function startRecording(mode: RecordMode): Promise<RecordState> {
  if (state.phase === "recording" || state.phase === "uploading") {
    throw new Error("A recording is already running");
  }
  settings = await readSettings();
  if (!settings.ingestKey) throw new Error("Set INGEST_KEY on the options page");
  const tab = await activeTab();
  if (!tab.id || !tab.url) throw new Error("No recordable tab");
  assertRecordable(tab.url, settings.webUrl);

  const startedAt = Date.now();
  clock = createClockAnchor(startedAt);
  const device = await readDevice(tab.id);
  const ingest = createIngestClient({ baseUrl: settings.webUrl, ingestKey: settings.ingestKey });
  const created = await ingest.createRecording({
    schemaVersion: SCHEMA_VERSION,
    kind: mode === "video" ? "video" : "screenshot",
    source: "extension",
    title: tab.title || tab.url,
    startedAtEpochMs: startedAt,
    page: { url: tab.url, title: tab.title || undefined },
    device,
    extension: {
      version: chrome.runtime.getManifest().version,
      captureMode: mode === "video" ? "tab-video" : mode === "fullpage" ? "fullpage-screenshot" : "tab-screenshot",
    },
  });
  sink = createEventSink({
    ingest,
    clock,
    recordingId: created.id,
    onError: (error) => rememberError(error),
  });
  normalizer = makeNormalizer(tab.id);
  sink.emit({
    type: "navigation",
    t: 0,
    url: tab.url,
    title: tab.title || undefined,
    navigationType: "load",
    isMainFrame: true,
    initiator: "user",
  });
  await chrome.debugger.attach({ tabId: tab.id }, "1.3");
  await chrome.debugger.sendCommand({ tabId: tab.id }, "Network.enable");
  await chrome.debugger.sendCommand({ tabId: tab.id }, "Runtime.enable");
  await chrome.debugger.sendCommand({ tabId: tab.id }, "Log.enable");
  await chrome.debugger.sendCommand({ tabId: tab.id }, "Page.enable");
  await chrome.debugger.sendCommand({ tabId: tab.id }, "Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: true,
  });
  state = {
    phase: "recording",
    startedAt,
    recordingId: created.id,
    shareUrl: created.shareUrl || `${settings.webUrl}/r/${created.id}`,
    editToken: created.editToken,
    tabId: tab.id,
  };
  await chrome.storage.session.set({ record: state });
  await chrome.tabs.sendMessage(tab.id, { type: "recorder-start", captureInputValues: settings.captureInputValues }).catch(() => undefined);
  await paintBadge();
  if (mode === "video") {
    await startVideo(tab.id, startedAt);
    stopTimer = setTimeout(() => void stopRecording("time"), LIMITS.maxRecordingDurationSec * 1000);
  } else {
    await takeScreenshot(tab.id, mode === "fullpage");
  }
  return state;
}

export async function stopRecording(reason: string): Promise<RecordState> {
  if (state.phase !== "recording" && state.phase !== "uploading") return state;
  if (stopTimer) clearTimeout(stopTimer);
  state = { ...state, phase: "uploading" };
  const tabId = state.tabId;
  try {
    if (reason === "detach" && sink && clock) {
      sink.emit({ type: "error", t: clock.now(), source: "capture", message: "Debugger detached", fatal: false });
    }
    if (reason === "time" && sink && clock) {
      sink.emit({ type: "error", t: clock.now(), source: "capture", message: "Time cap reached", fatal: true });
    }
    const video = await stopVideo();
    await normalizer?.close();
    if (video && settings && state.recordingId && clock) await uploadVideo(video);
    if (settings && state.recordingId && clock) {
      const ingest = createIngestClient({ baseUrl: settings.webUrl, ingestKey: settings.ingestKey });
      await ingest.finalize(state.recordingId, { endedAtEpochMs: Date.now(), durationMs: clock.now() });
    }
    const saved = await rememberRecording({
      id: state.recordingId || "",
      title: "Recording",
      url: state.shareUrl || "",
      editToken: state.editToken || "",
      at: Date.now(),
    });
    void saved;
    if (state.shareUrl && state.editToken) {
      await chrome.tabs.create({ url: `${state.shareUrl}#edit=${encodeURIComponent(state.editToken)}` });
    }
    state = { ...state, phase: "done" };
  } catch (error) {
    state = { ...state, phase: "failed", error: error instanceof Error ? error.message : "Stop failed" };
  } finally {
    if (badgeTimer) clearInterval(badgeTimer);
    if (tabId !== undefined) chrome.debugger.detach({ tabId }).catch(() => undefined);
    await chrome.action.setBadgeText({ text: "" });
    normalizer = undefined;
    sink = undefined;
    clock = undefined;
    await chrome.storage.session.remove("record");
  }
  return state;
}

export function onDebuggerEvent(tabId: number, method: string, params: unknown): void {
  if (state.tabId !== tabId || !normalizer) return;
  normalizer.handle(method, params);
}

export function onAction(epochMs: number, event: Record<string, unknown>): void {
  if (!sink || !clock) return;
  sink.emit({ ...event, t: clock.toT(epochMs) } as Parameters<Sink["emit"]>[0]);
}

export async function onDebuggerDetach(tabId: number): Promise<void> {
  if (state.tabId !== tabId || state.phase !== "recording") return;
  await stopRecording("detach");
}

async function startVideo(tabId: number, t0: number): Promise<void> {
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  await ensureOffscreen();
  const audio = settings?.recordAudio === true;
  const response = await chrome.runtime.sendMessage({ target: "offscreen", type: "start", streamId, audio, t0 });
  if (!response?.ok) throw new Error(response?.error || "Offscreen recorder did not start");
}

async function stopVideo(): Promise<{ bytes: Uint8Array; poster?: Uint8Array; mimeType: string; startOffsetMs: number; width: number; height: number } | null> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (contexts.length === 0) return null;
  const response = (await chrome.runtime.sendMessage({ target: "offscreen", type: "stop" })) as {
    ok?: boolean;
    videoId?: string;
    posterId?: string;
    mimeType?: string;
    startOffsetMs?: number;
    width?: number;
    height?: number;
  };
  if (!response?.ok || !response.videoId) return null;
  const bytes = await loadMedia(response.videoId);
  await deleteMedia(response.videoId);
  const poster = response.posterId ? await loadMedia(response.posterId) : undefined;
  if (response.posterId) await deleteMedia(response.posterId);
  if (!bytes) return null;
  return {
    bytes,
    poster,
    mimeType: response.mimeType || "video/webm",
    startOffsetMs: response.startOffsetMs || 0,
    width: response.width || 1280,
    height: response.height || 720,
  };
}

async function uploadVideo(video: { bytes: Uint8Array; poster?: Uint8Array; mimeType: string; startOffsetMs: number; width: number; height: number }): Promise<void> {
  if (!settings || !state.recordingId || !clock) return;
  const capped = video.bytes.subarray(0, LIMITS.maxVideoBytes);
  const ingest = createIngestClient({ baseUrl: settings.webUrl, ingestKey: settings.ingestKey });
  let posterId: string | undefined;
  if (video.poster && video.poster.byteLength > 0) {
    const poster = await ingest.initAsset(state.recordingId, {
      kind: "video-poster",
      contentType: "image/jpeg",
      sizeBytes: video.poster.byteLength,
    });
    await ingest.uploadToSignedUrl(poster.upload.url, video.poster, poster.upload.headers);
    await ingest.completeAsset(state.recordingId, poster.assetId, { kind: "video-poster" });
    posterId = poster.assetId;
  }
  const asset = await ingest.initAsset(state.recordingId, {
    kind: "video-segment",
    contentType: video.mimeType,
    sizeBytes: capped.byteLength,
  });
  await ingest.uploadToSignedUrl(asset.upload.url, capped, asset.upload.headers);
  await ingest.completeAsset(state.recordingId, asset.assetId, {
    kind: "video-segment",
    segment: {
      index: 0,
      mimeType: "video/webm",
      startOffsetMs: video.startOffsetMs,
      durationMs: Math.max(0, clock.now() - video.startOffsetMs),
      width: video.width,
      height: video.height,
      fps: 30,
      hasAudio: settings.recordAudio,
      sizeBytes: capped.byteLength,
      posterAssetId: posterId,
    },
  });
}

async function takeScreenshot(tabId: number, fullPage: boolean): Promise<void> {
  if (!settings || !state.recordingId || !clock) return;
  let bytes: Uint8Array;
  let width = 0;
  let height = 0;
  if (fullPage) {
    const shot = (await chrome.debugger.sendCommand({ tabId }, "Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    })) as { data?: string };
    bytes = Uint8Array.from(atob(shot.data || ""), (char) => char.charCodeAt(0));
  } else {
    const tab = await chrome.tabs.get(tabId);
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const response = await fetch(url);
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  const size = pngSize(bytes);
  width = size.width;
  height = size.height;
  const ingest = createIngestClient({ baseUrl: settings.webUrl, ingestKey: settings.ingestKey });
  const asset = await ingest.initAsset(state.recordingId, { kind: "screenshot", contentType: "image/png", sizeBytes: bytes.byteLength });
  await ingest.uploadToSignedUrl(asset.upload.url, bytes, asset.upload.headers);
  await ingest.completeAsset(state.recordingId, asset.assetId, {
    kind: "screenshot",
    screenshot: {
      t: clock.now(),
      kind: fullPage ? "fullpage" : "viewport",
      mimeType: "image/png",
      width,
      height,
      dpr: 1,
      sizeBytes: bytes.byteLength,
    },
  });
  await stopRecording("screenshot");
}

async function ensureOffscreen(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (contexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["USER_MEDIA"],
    justification: "Record the current tab with MediaRecorder",
  });
}

async function readDevice(tabId: number): Promise<DeviceInfo> {
  const [injected] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const connection = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection;
      const brands = (navigator as Navigator & { userAgentData?: { brands?: Array<{ brand: string; version: string }> } }).userAgentData?.brands;
      return {
        userAgent: navigator.userAgent,
        language: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        width: window.innerWidth,
        height: window.innerHeight,
        dpr: window.devicePixelRatio || 1,
        screenWidth: screen.width,
        screenHeight: screen.height,
        hardware: navigator.hardwareConcurrency || 0,
        memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
        touch: navigator.maxTouchPoints > 0,
        dark: matchMedia("(prefers-color-scheme: dark)").matches,
        brands,
        connection: connection
          ? { effectiveType: connection.effectiveType, downlinkMbps: connection.downlink, rttMs: connection.rtt, saveData: connection.saveData }
          : undefined,
      };
    },
  });
  const value = injected?.result as {
    userAgent: string;
    language: string;
    timezone: string;
    width: number;
    height: number;
    dpr: number;
    screenWidth: number;
    screenHeight: number;
    hardware: number;
    memory?: number;
    touch: boolean;
    dark: boolean;
    brands?: Array<{ brand: string; version: string }>;
    connection?: DeviceInfo["network"];
  };
  const brand = value.brands?.find((item) => !/not.a.brand/i.test(item.brand) && !/chromium/i.test(item.brand));
  const version = /Chrome\/([\d.]+)/.exec(value.userAgent)?.[1] ?? brand?.version ?? "0";
  return {
    userAgent: value.userAgent,
    browser: { name: brand?.brand || "Chrome", version },
    os: { name: navigator.userAgent.includes("Windows") ? "Windows" : "Unknown" },
    viewport: { width: value.width, height: value.height, dpr: value.dpr },
    screen: { width: value.screenWidth, height: value.screenHeight },
    language: value.language,
    timezone: value.timezone,
    colorScheme: value.dark ? "dark" : "light",
    touch: value.touch,
    hardwareConcurrency: value.hardware || undefined,
    deviceMemoryGb: value.memory,
    network: value.connection,
  };
}

function makeNormalizer(tabId: number): Normalizer {
  if (!clock || !sink || !settings) throw new Error("Recorder is not open");
  return createCdpNormalizer({
    clock,
    transport: {
      send: async <T>(method: string, params?: Record<string, unknown>) =>
        (await chrome.debugger.sendCommand({ tabId }, method, params)) as T,
    },
    sink,
    options: {
      captureBodies: settings.captureBodies,
      captureInputValues: settings.captureInputValues,
      redactHeaders: [...DEFAULT_REDACTED_HEADERS],
      redactQueryParams: [...DEFAULT_REDACTED_QUERY_PARAMS],
    },
    skipMainFrameNavigations: 1,
  });
}

function assertRecordable(url: string, webUrl: string): void {
  const reason = recordableReason(url, webUrl);
  if (reason) throw new Error(reason);
}

function pngSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 24 || bytes[0] !== 0x89) return { width: 1, height: 1 };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

async function activeTab(): Promise<chrome.tabs.Tab> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error("No active tab");
  return tab;
}

async function paintBadge(): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ color: "#b91c1c" });
  const tick = async () => {
    if (!state.startedAt || state.phase !== "recording") return;
    const elapsed = Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
    const text = elapsed < 600 ? `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}` : "REC";
    await chrome.action.setBadgeText({ text });
  };
  await tick();
  if (badgeTimer) clearInterval(badgeTimer);
  badgeTimer = setInterval(() => void tick(), 1000);
}

function rememberError(error: unknown): void {
  state = { ...state, error: error instanceof Error ? error.message : "Ingest failed" };
}

export type { SavedRecording };
