import {
  currentState,
  deleteSavedRecording,
  discardRecording,
  dismissState,
  enableVideo,
  finishSavedRecording,
  onAction,
  onDebuggerDetach,
  onDebuggerEvent,
  onTabUpdated,
  recorderConfigFor,
  resumeRecording,
  startRecording,
  stopRecording,
  toggleRecording,
} from "../lib/controller";

export default defineBackground(() => {
  // After Chrome wakes the service worker, restore a running recording before answering anyone.
  const ready = resumeRecording().catch((error) => setFailure(error));
  const reply = <T>(sendResponse: (value: T) => void, work: () => Promise<T> | T, fallback: (error: unknown) => T) => {
    void ready
      .then(() => work())
      .then((value) => sendResponse(value))
      .catch((error) => sendResponse(fallback(error)));
  };
  const failed = (label: string) => (error: unknown) => ({
    phase: "failed",
    error: error instanceof Error ? error.message : `${label} failed`,
  });
  const result = (label: string) => (error: unknown) => ({
    ok: false,
    error: error instanceof Error ? error.message : `${label} failed`,
  });

  chrome.commands.onCommand.addListener((command) => {
    if (command === "toggle-record") void ready.then(() => toggleRecording()).catch((error) => setFailure(error));
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target === "offscreen") return;
    const tabId = sender.tab?.id;
    switch (message?.type) {
      case "recorder-hello":
        reply(sendResponse, () => recorderConfigFor(tabId), () => ({ record: false }));
        return true;
      case "status":
        reply(sendResponse, () => currentState(), () => ({ phase: "idle" }));
        return true;
      case "start":
        reply(
          sendResponse,
          () => startRecording(message.mode === "fullpage" || message.mode === "screenshot" ? message.mode : "video"),
          failed("Start"),
        );
        return true;
      case "stop":
        reply(sendResponse, () => stopRecording("user"), failed("Stop"));
        return true;
      case "dismiss":
        reply(sendResponse, () => dismissState(), failed("Dismiss"));
        return true;
      case "discard":
        reply(sendResponse, () => discardRecording(), failed("Discard"));
        return true;
      case "enable-video":
        reply(sendResponse, () => enableVideo(), failed("Video"));
        return true;
      case "delete-saved":
        if (!message.entry) return;
        reply(sendResponse, async () => (await deleteSavedRecording(message.entry), { ok: true }), result("Delete"));
        return true;
      case "finish-saved":
        if (!message.entry) return;
        reply(sendResponse, async () => (await finishSavedRecording(message.entry), { ok: true }), result("Finish"));
        return true;
      case "action":
        if (message.payload && sender.tab?.id !== undefined) {
          const { epochMs, event } = message.payload;
          void ready.then(() => onAction(Number(epochMs) || Date.now(), event || {}));
        }
        return;
      default:
        return;
    }
  });

  chrome.debugger.onEvent.addListener((source, method, params) => {
    if (source.tabId === undefined) return;
    const tabId = source.tabId;
    void ready.then(() => onDebuggerEvent(tabId, method, params));
  });

  chrome.debugger.onDetach.addListener((source, reason) => {
    if (source.tabId === undefined) return;
    void ready.then(() => onDebuggerDetach(source.tabId as number, reason));
  });

  // A recording started on a new tab begins capturing as soon as a website loads in that tab.
  chrome.tabs.onUpdated.addListener((tabId, _changeInfo, tab) => {
    void ready.then(() => onTabUpdated(tabId, tab));
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name === "offscreen") port.onDisconnect.addListener(() => undefined);
  });
});

function setFailure(error: unknown): void {
  console.error(error instanceof Error ? error.message : error);
}
