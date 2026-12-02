import { onAction, onDebuggerDetach, onDebuggerEvent, resumeRecording, startRecording, stopRecording, toggleRecording, currentState } from "../lib/controller";

export default defineBackground(() => {
  chrome.commands.onCommand.addListener((command) => {
    if (command === "toggle-record") void toggleRecording().catch((error) => setFailure(error));
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.target === "offscreen") return;
    if (message?.type === "status") {
      sendResponse(currentState());
      return;
    }
    if (message?.type === "start") {
      void startRecording(message.mode === "fullpage" || message.mode === "screenshot" ? message.mode : "video")
        .then((state) => sendResponse(state))
        .catch((error) => sendResponse({ phase: "failed", error: error instanceof Error ? error.message : "Start failed" }));
      return true;
    }
    if (message?.type === "stop") {
      void stopRecording("user").then((state) => sendResponse(state));
      return true;
    }
    if (message?.type === "action" && message.payload) {
      onAction(Number(message.payload.epochMs) || Date.now(), message.payload.event || {});
    }
  });

  chrome.debugger.onEvent.addListener((source, method, params) => {
    if (source.tabId === undefined) return;
    onDebuggerEvent(source.tabId, method, params);
  });

  chrome.debugger.onDetach.addListener((source) => {
    if (source.tabId === undefined) return;
    void onDebuggerDetach(source.tabId);
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name === "offscreen") port.onDisconnect.addListener(() => undefined);
  });

  void resumeRecording();
});

function setFailure(error: unknown): void {
  console.error(error instanceof Error ? error.message : error);
}
