import { createCdpNormalizer, createEventSink, createIngestClient } from "@pangash/capture-core";
import { DEFAULT_REDACTED_HEADERS, DEFAULT_REDACTED_QUERY_PARAMS, LIMITS, SCHEMA_VERSION, createClockAnchor, type ClockAnchor, type DeviceInfo } from "@pangash/schema";
import { deleteMedia, loadMedia } from "./media-store";
import { isHttpUrl, recordableReason } from "./policy";
import { forgetRecording, readSettings, rememberRecording, updateRecent, type ExtensionSettings, type SavedRecording } from "./settings";

export type RecordMode = "video" | "screenshot" | "fullpage";

export interface RecordState {
  phase: "idle" | "recording" | "uploading" | "done" | "failed";
  mode?: RecordMode;
  startedAt?: number;
  /** True while the tab is on a page Chrome will not let us debug (new tab, about:blank). Capture starts when a website loads. */
  waiting?: boolean;
  /** True when the recording began on a blank tab. The title is set from the first website that loads. */
  armed?: boolean;
  /** True while the tab video is being captured. */
  video?: boolean;
  recordingId?: string;
  shareUrl?: string;
  editToken?: string;
  /** Fatal problem. Shown as an error. */
  error?: string;
  /** Non-fatal problems (a batch was rejected, no video, and so on). */
  warnings?: string[];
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
/** Single in-flight stop. A second Stop (button, shortcut, debugger Cancel) joins this one instead of racing it. */
let stopping: Promise<RecordState> | undefined;

export function currentState(): RecordState {
  return state;
}

export async function toggleRecording(): Promise<RecordState> {
  if (state.phase === "recording" || state.phase === "uploading") return stopRecording("user");
  return startRecording("video");
}

/** Tells a freshly loaded page (after reload or navigation) whether it must record actions. */
export function recorderConfigFor(tabId: number | undefined): { record: boolean; captureInputValues?: "safe" | "none" } {
  if (tabId === undefined || state.phase !== "recording" || state.tabId !== tabId) return { record: false };
  return { record: true, captureInputValues: settings?.captureInputValues ?? "safe" };
}

/** Clear a finished (done/failed) state so the popup returns to the idle card. */
export function dismissState(): RecordState {
  if (state.phase === "done" || state.phase === "failed") state = { phase: "idle" };
  return state;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function addWarning(message: string): void {
  const warnings = state.warnings ?? [];
  if (warnings.includes(message) || warnings.length >= 5) return;
  state = { ...state, warnings: [...warnings, message] };
}

async function deleteRemote(webUrl: string, recordingId: string, editToken: string | undefined, ingestKey: string): Promise<void> {
  await fetch(`${webUrl}/api/v1/recordings/${recordingId}`, {
    method: "DELETE",
    headers: editToken ? { "x-edit-token": editToken } : { authorization: `Bearer ${ingestKey}` },
  }).catch(() => undefined);
}

function releaseRun(): void {
  if (stopTimer) clearTimeout(stopTimer);
  if (badgeTimer) clearInterval(badgeTimer);
  stopTimer = undefined;
  badgeTimer = undefined;
  normalizer = undefined;
  sink = undefined;
  clock = undefined;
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
  if (!saved.waiting) {
    await attachDebugger(saved.tabId).catch(() => {
      state = { ...state, waiting: true };
    });
  }
  await paintBadge();
}

const DEBUG_DOMAINS = ["Network.enable", "Runtime.enable", "Log.enable", "Page.enable"] as const;

/** Attach the debugger and switch on the capture domains. Safe to call again for an already attached tab. */
async function attachDebugger(tabId: number): Promise<void> {
  try {
    await chrome.debugger.attach({ tabId }, "1.3");
  } catch (error) {
    if (!/already attached/i.test(errorText(error, ""))) throw error;
  }
  for (const method of DEBUG_DOMAINS) await chrome.debugger.sendCommand({ tabId }, method);
  await chrome.debugger.sendCommand({ tabId }, "Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: true,
  });
}

async function persistState(): Promise<void> {
  if (state.phase === "recording") await chrome.storage.session.set({ record: state });
}

let attaching: Promise<void> | undefined;

/**
 * Start capturing a tab that is already being recorded. Used when the recording began on a new tab
 * and a website has now loaded, and to reconnect after Chrome drops the debugger.
 */
function connectTab(tab: { id: number; url?: string; title?: string }): Promise<void> {
  if (attaching) return attaching;
  attaching = (async () => {
    if (!settings || !clock || !sink || state.phase !== "recording" || state.tabId !== tab.id) return;
    const reason = isHttpUrl(tab.url) ? recordableReason(tab.url!, settings.webUrl) : "not a web page";
    if (reason) return;
    await attachDebugger(tab.id);
    const wasWaiting = state.waiting === true;
    state = { ...state, waiting: false };
    await persistState();
    if (wasWaiting) {
      sink.emit({
        type: "navigation",
        t: clock.now(),
        url: tab.url!,
        title: tab.title || undefined,
        navigationType: "load",
        isMainFrame: true,
        initiator: "page",
      });
    }
    await chrome.tabs.sendMessage(tab.id, { type: "recorder-start", captureInputValues: settings.captureInputValues }).catch(() => undefined);
  })()
    .catch(() => undefined)
    .finally(() => {
      attaching = undefined;
    });
  return attaching;
}

/** Called for every tab update. Starts capture once a waiting tab shows a website. */
export function onTabUpdated(tabId: number, tab: chrome.tabs.Tab): void {
  if (state.phase !== "recording" || state.tabId !== tabId || !state.waiting || !isHttpUrl(tab.url)) return;
  void connectTab({ id: tabId, url: tab.url, title: tab.title });
}

/** Ask for tab video while recording. Needs a click on the extension (Chrome ties tab capture to a user action). */
export async function enableVideo(): Promise<RecordState> {
  if (state.phase !== "recording" || state.tabId === undefined || !state.startedAt) throw new Error("No recording is running");
  if (state.video) return state;
  const tab = await chrome.tabs.get(state.tabId);
  if (!isHttpUrl(tab.url)) throw new Error("Load a website in this tab first. Chrome cannot capture its own pages.");
  await startVideo(state.tabId, state.startedAt);
  state = { ...state, video: true, warnings: (state.warnings ?? []).filter((warning) => !warning.startsWith("Video")) };
  await persistState();
  return state;
}

export async function startRecording(mode: RecordMode): Promise<RecordState> {
  if (state.phase === "recording" || state.phase === "uploading" || stopping) {
    throw new Error("A recording is already running");
  }
  state = { phase: "idle" };
  settings = await readSettings();
  if (!settings.ingestKey) throw new Error("Set INGEST_KEY on the options page");
  const tab = await activeTab();
  if (!tab.id) throw new Error("No recordable tab");
  const tabUrl = tab.url || tab.pendingUrl || "";
  // A new tab or blank page cannot be debugged yet. Video recordings wait there until a website loads.
  const live = isHttpUrl(tabUrl);
  if (live) assertRecordable(tabUrl, settings.webUrl);
  else if (mode !== "video") throw new Error("Open a website first. Screenshots need a loaded page.");

  const startedAt = Date.now();
  clock = createClockAnchor(startedAt);
  const device = live ? await readDevice(tab.id) : fallbackDevice();
  const ingest = createIngestClient({ baseUrl: settings.webUrl, ingestKey: settings.ingestKey });
  const pageTitle = live ? clipTitle(tab.title || tabUrl || "Recording") : "New recording";
  const created = await ingest.createRecording({
    schemaVersion: SCHEMA_VERSION,
    kind: mode === "video" ? "video" : "screenshot",
    source: "extension",
    title: pageTitle,
    startedAtEpochMs: startedAt,
    page: { url: live ? tabUrl : "about:blank", title: (live ? clipTitle(tab.title) : "") || undefined },
    device,
    extension: {
      version: chrome.runtime.getManifest().version,
      captureMode: mode === "video" ? "tab-video" : mode === "fullpage" ? "fullpage-screenshot" : "tab-screenshot",
    },
  });
  const shareUrl = created.shareUrl || `${settings.webUrl}/r/${created.id}`;
  // Show the recording in the popup list right away, so it can always be found, opened or deleted.
  await rememberRecording({
    id: created.id,
    title: pageTitle,
    url: shareUrl,
    editToken: created.editToken,
    at: startedAt,
    status: "recording",
  });
  try {
    sink = createEventSink({
      ingest,
      clock,
      recordingId: created.id,
      onError: (error) => rememberError(error),
    });
    normalizer = makeNormalizer(tab.id);
    if (live) {
      sink.emit({
        type: "navigation",
        t: 0,
        url: tabUrl,
        title: tab.title || undefined,
        navigationType: "load",
        isMainFrame: true,
        initiator: "user",
      });
    }
    // about:blank can be debugged, so attach now and the first page load is captured completely.
    // Chrome's own pages (new tab) cannot, so those wait for a website.
    const attachNow = live || tabUrl === "about:blank";
    state = { phase: "recording", mode, startedAt, waiting: !attachNow, armed: !live, recordingId: created.id, shareUrl, editToken: created.editToken, tabId: tab.id };
    if (attachNow) {
      await attachDebugger(tab.id);
      await chrome.tabs.sendMessage(tab.id, { type: "recorder-start", captureInputValues: settings.captureInputValues }).catch(() => undefined);
    }
    await persistState();
    await paintBadge();
    if (mode === "video") {
      // Video is best effort. Network, console and actions are still recorded when the tab cannot be captured.
      await startVideo(tab.id, startedAt)
        .then(() => {
          state = { ...state, video: true };
        })
        .catch((error: unknown) => {
          addWarning(live ? `Video unavailable: ${errorText(error, "capture failed")}` : "Video starts after a website loads. Click Add video then.");
        });
      await persistState();
      stopTimer = setTimeout(() => void stopRecording("time"), LIMITS.maxRecordingDurationSec * 1000);
    } else {
      await takeScreenshot(tab.id, mode === "fullpage");
    }
    return state;
  } catch (error) {
    // Starting failed half way. Undo everything so no ghost recording keeps running or sits in the library.
    const message = errorText(error, "Start failed");
    const tabId = tab.id;
    // Leave the "recording" phase first so the detach below is not mistaken for a dropped session.
    state = { phase: "failed", error: `Could not start recording: ${message}` };
    releaseRun();
    await stopVideo().catch(() => null);
    await chrome.debugger.detach({ tabId }).catch(() => undefined);
    await chrome.action.setBadgeText({ text: "" }).catch(() => undefined);
    await chrome.storage.session.remove("record").catch(() => undefined);
    await deleteRemote(settings.webUrl, created.id, created.editToken, settings.ingestKey);
    await forgetRecording(created.id);
    throw new Error(state.error);
  }
}

export function stopRecording(reason: string): Promise<RecordState> {
  if (stopping) return stopping;
  if (state.phase !== "recording") return Promise.resolve(state);
  stopping = runStop(reason).finally(() => {
    stopping = undefined;
  });
  return stopping;
}

async function runStop(reason: string): Promise<RecordState> {
  // Work on local copies. The shared variables are cleared only at the very end.
  const run = { settings: settings ?? (await readSettings()), clock, sink, normalizer, state };
  const startedAt = run.state.startedAt ?? Date.now();
  const runClock = run.clock ?? createClockAnchor(startedAt);
  const { recordingId, tabId, mode } = run.state;
  const warnings = [...(run.state.warnings ?? [])];
  state = { ...state, phase: "uploading" };
  if (stopTimer) clearTimeout(stopTimer);

  const step = async <T>(label: string, work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      warnings.push(`${label}: ${errorText(error, "failed")}`);
      return undefined;
    }
  };

  if (reason === "detach") run.sink?.emit({ type: "error", t: runClock.now(), source: "capture", message: "Debugger detached", fatal: false });
  if (reason === "time") run.sink?.emit({ type: "error", t: runClock.now(), source: "capture", message: "Time cap reached", fatal: true });

  const video = mode === "video" || mode === undefined ? await step("Video capture", stopVideo) : undefined;
  await step("Event upload", async () => {
    await run.normalizer?.close();
  });
  if (mode === "video" || mode === undefined) {
    if (!video) {
      if (!warnings.some((warning) => warning.startsWith("Video"))) warnings.push("No video was captured");
    }
    else if (recordingId) await step("Video upload", () => uploadVideo(video, { settings: run.settings, clock: runClock, recordingId }));
  }

  let finalized = false;
  if (recordingId) {
    const ingest = createIngestClient({ baseUrl: run.settings.webUrl, ingestKey: run.settings.ingestKey });
    try {
      // A recording that began on a blank tab is titled after the site that loaded.
      let title: string | undefined;
      if (run.state.armed && tabId !== undefined) {
        const tab = await chrome.tabs.get(tabId).catch(() => undefined);
        if (tab && isHttpUrl(tab.url)) title = clipTitle(tab.title || tab.url) || undefined;
      }
      await ingest.finalize(recordingId, { endedAtEpochMs: Date.now(), durationMs: runClock.now(), title });
      if (title) await updateRecent(recordingId, { title }).catch(() => undefined);
      finalized = true;
    } catch (error) {
      warnings.push(`Finish: ${errorText(error, "failed")}`);
    }
    await updateRecent(recordingId, { status: finalized ? "ready" : "failed" }).catch(() => undefined);
  }

  releaseRun();
  if (tabId !== undefined) await chrome.debugger.detach({ tabId }).catch(() => undefined);
  await chrome.action.setBadgeText({ text: "" }).catch(() => undefined);
  await chrome.storage.session.remove("record").catch(() => undefined);

  if (finalized) {
    state = { ...run.state, phase: "done", error: undefined, warnings: warnings.length > 0 ? warnings : undefined };
    if (run.state.shareUrl && run.state.editToken) {
      await chrome.tabs.create({ url: `${run.state.shareUrl}#edit=${encodeURIComponent(run.state.editToken)}` }).catch(() => undefined);
    }
  } else {
    state = { ...run.state, phase: "failed", error: "Recording could not be finished. Open it from the Library and use Finish recording.", warnings };
  }
  return state;
}

/** Throw the current recording away: stop capture, delete it from the server, forget it locally. */
export async function discardRecording(): Promise<RecordState> {
  if (stopping) await stopping.catch(() => undefined);
  if (state.phase !== "recording") {
    state = { phase: "idle" };
    return state;
  }
  const { recordingId, editToken, tabId } = state;
  const active = settings ?? (await readSettings());
  // Leave the "recording" phase first so the detach below is not mistaken for a dropped session.
  state = { phase: "idle" };
  releaseRun();
  await stopVideo().catch(() => null);
  if (tabId !== undefined) await chrome.debugger.detach({ tabId }).catch(() => undefined);
  await chrome.action.setBadgeText({ text: "" }).catch(() => undefined);
  await chrome.storage.session.remove("record").catch(() => undefined);
  if (recordingId) {
    await deleteRemote(active.webUrl, recordingId, editToken, active.ingestKey);
    await forgetRecording(recordingId);
  }
  return state;
}

/** Delete a saved recording (from the popup list). */
export async function deleteSavedRecording(entry: SavedRecording): Promise<void> {
  const active = await readSettings();
  const response = await fetch(`${active.webUrl}/api/v1/recordings/${entry.id}`, {
    method: "DELETE",
    headers: entry.editToken ? { "x-edit-token": entry.editToken } : { authorization: `Bearer ${active.ingestKey}` },
  });
  if (!response.ok && response.status !== 404) throw new Error(`Delete failed (${response.status})`);
  await forgetRecording(entry.id);
}

/** Finish a recording that was left open (service worker restarted, Chrome closed). */
export async function finishSavedRecording(entry: SavedRecording): Promise<void> {
  const active = await readSettings();
  const ingest = createIngestClient({ baseUrl: active.webUrl, ingestKey: active.ingestKey });
  await ingest.finalize(entry.id, { endedAtEpochMs: Date.now(), durationMs: Math.max(0, Date.now() - entry.at) });
  await updateRecent(entry.id, { status: "ready" });
}

export function onDebuggerEvent(tabId: number, method: string, params: unknown): void {
  if (state.tabId !== tabId || !normalizer) return;
  normalizer.handle(method, params);
}

export function onAction(epochMs: number, event: Record<string, unknown>): void {
  if (!sink || !clock) return;
  const t = clock.toT(epochMs);
  if (event.type === "action" && typeof event.kind === "string") {
    sink.emit({ ...event, type: "action", t, actor: "user" } as Parameters<Sink["emit"]>[0]);
    return;
  }
  if (event.type === "error") {
    sink.emit({
      type: "error",
      t,
      source: "unhandledrejection",
      message: String(event.message ?? "Unhandled rejection").slice(0, LIMITS.consoleTextMaxChars),
      name: typeof event.name === "string" ? event.name : undefined,
      url: typeof event.url === "string" ? event.url : undefined,
    });
  }
}

/**
 * Chrome ended the debugger session. Only the user pressing Cancel on the yellow bar, or the tab closing,
 * ends the recording. Anything else (a reload, a switch to a page that cannot be debugged) reconnects.
 */
export async function onDebuggerDetach(tabId: number, reason: string): Promise<void> {
  if (state.tabId !== tabId || state.phase !== "recording") return;
  if (reason === "canceled_by_user") {
    await stopRecording("detach");
    return;
  }
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  if (!tab) {
    await stopRecording("detach");
    return;
  }
  addWarning(`Chrome detached the debugger (${reason}). Reconnecting.`);
  state = { ...state, waiting: true };
  await persistState();
  for (let attempt = 0; attempt < 5 && state.phase === "recording" && state.waiting; attempt += 1) {
    const current = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!current) {
      await stopRecording("detach");
      return;
    }
    if (isHttpUrl(current.url)) await connectTab({ id: tabId, url: current.url, title: current.title });
    if (!state.waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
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

async function uploadVideo(
  video: { bytes: Uint8Array; poster?: Uint8Array; mimeType: string; startOffsetMs: number; width: number; height: number },
  run: { settings: ExtensionSettings; clock: ClockAnchor; recordingId: string },
): Promise<void> {
  const { settings, clock, recordingId } = run;
  const capped = video.bytes.subarray(0, LIMITS.maxVideoBytes);
  const ingest = createIngestClient({ baseUrl: settings.webUrl, ingestKey: settings.ingestKey });
  let posterId: string | undefined;
  if (video.poster && video.poster.byteLength > 0) {
    try {
      const poster = await ingest.initAsset(recordingId, {
        kind: "video-poster",
        contentType: "image/jpeg",
        sizeBytes: video.poster.byteLength,
      });
      await ingest.uploadToSignedUrl(poster.upload.url, video.poster, poster.upload.headers);
      await ingest.completeAsset(recordingId, poster.assetId, { kind: "video-poster" });
      posterId = poster.assetId;
    } catch {
      posterId = undefined; // The poster is optional. The video itself still uploads.
    }
  }
  const asset = await ingest.initAsset(recordingId, {
    kind: "video-segment",
    contentType: video.mimeType,
    sizeBytes: capped.byteLength,
  });
  await ingest.uploadToSignedUrl(asset.upload.url, capped, asset.upload.headers);
  await ingest.completeAsset(recordingId, asset.assetId, {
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

/** Device info for a tab we cannot inject into (a new tab page). Good enough for the recording header. */
function fallbackDevice(): DeviceInfo {
  const userAgent = navigator.userAgent;
  return {
    userAgent,
    browser: { name: "Chrome", version: /Chrome\/([\d.]+)/.exec(userAgent)?.[1] ?? "0" },
    os: { name: userAgent.includes("Windows") ? "Windows" : userAgent.includes("Mac") ? "macOS" : "Unknown" },
    viewport: { width: 1280, height: 720, dpr: 1 },
    language: navigator.language || "en",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  };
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
    // The tab is already loaded when recording starts, so the first navigation seen is a real one (for example a reload).
    skipMainFrameNavigations: 0,
  });
}

function clipTitle(value: string | undefined): string {
  const text = (value ?? "").trim();
  if (!text) return "";
  return text.length <= LIMITS.maxTitleLength ? text : text.slice(0, LIMITS.maxTitleLength);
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

/** Upload problems during capture are warnings. They must never replace the Stop button with an error. */
function rememberError(error: unknown): void {
  if (state.phase !== "recording" && state.phase !== "uploading") return;
  addWarning(errorText(error, "Ingest failed").slice(0, 160));
}

export type { SavedRecording };
