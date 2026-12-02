import { loadMedia, saveMedia } from "../../lib/media-store";

let recorder: MediaRecorder | undefined;
let chunks: Blob[] = [];
let startOffsetMs = 0;
let mimeType = "video/webm";
let width = 1280;
let height = 720;
let port: chrome.runtime.Port | undefined;
const videoId = "current-video";
const posterId = "current-poster";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "offscreen") return;
  if (message.type === "start") {
    void start(String(message.streamId), message.audio === true, Number(message.t0) || Date.now())
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : "record failed" }));
    return true;
  }
  if (message.type === "stop") {
    void stop().then((result) => sendResponse(result));
    return true;
  }
});

async function start(streamId: string, audio: boolean, t0: number): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: audio ? { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } } : false,
    video: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
  } as MediaStreamConstraints);
  const track = stream.getVideoTracks()[0];
  const settings = track?.getSettings();
  width = settings?.width || width;
  height = settings?.height || height;
  mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm;codecs=vp8";
  chunks = [];
  recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
  recorder.onstart = () => {
    startOffsetMs = Math.max(0, Date.now() - t0);
  };
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  recorder.start(1000);
  void capturePoster(stream);
  if (!port) {
    port = chrome.runtime.connect({ name: "offscreen" });
    port.onDisconnect.addListener(() => {
      port = undefined;
    });
    setInterval(() => {
      if (!port) port = chrome.runtime.connect({ name: "offscreen" });
      try {
        port.postMessage({ type: "ping" });
      } catch {
        port = undefined;
      }
    }, 20_000);
  }
}

async function capturePoster(stream: MediaStream): Promise<void> {
  const video = document.createElement("video");
  video.srcObject = stream;
  video.muted = true;
  await video.play().catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(video, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((value) => resolve(value), "image/jpeg", 0.7));
  if (!blob) return;
  await saveMedia(posterId, new Uint8Array(await blob.arrayBuffer()));
}

async function stop(): Promise<{ ok: boolean; videoId?: string; posterId?: string; mimeType?: string; startOffsetMs?: number; width?: number; height?: number; sizeBytes?: number }> {
  const current = recorder;
  if (!current) return { ok: false };
  if (current.state !== "inactive") {
    await new Promise<void>((resolve) => {
      current.onstop = () => resolve();
      current.stop();
    });
  }
  for (const track of current.stream.getTracks()) track.stop();
  const blob = new Blob(chunks, { type: mimeType });
  recorder = undefined;
  chunks = [];
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await saveMedia(videoId, bytes);
  const poster = await loadMedia(posterId);
  return {
    ok: true,
    videoId,
    posterId: poster ? posterId : undefined,
    mimeType: "video/webm",
    startOffsetMs,
    width,
    height,
    sizeBytes: bytes.byteLength,
  };
}
