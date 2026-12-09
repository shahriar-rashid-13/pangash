import { installActionRecorder } from "@pangash/capture-core/page";

export default defineContentScript({
  matches: ["http://*/*", "https://*/*"],
  allFrames: true,
  runAt: "document_start",
  main() {
    const marker = "__pangashActionRecorder";
    const root = globalThis as typeof globalThis & { [marker]?: boolean };

    const start = (captureInputValues: unknown) => {
      if (root[marker]) return;
      root[marker] = true;
      installActionRecorder(
        (payload) => {
          chrome.runtime.sendMessage({ type: "action", payload }).catch(() => undefined);
        },
        { captureInputValues: captureInputValues === "none" ? "none" : "safe" },
      );
    };

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type !== "recorder-start") return;
      start(message.captureInputValues);
      sendResponse({ ok: true });
    });

    // A reload, hard reload or navigation creates a fresh content script with no listeners.
    // Ask the background whether this tab is being recorded and re-arm the recorder if so.
    chrome.runtime
      .sendMessage({ type: "recorder-hello" })
      .then((reply: { record?: boolean; captureInputValues?: string } | undefined) => {
        if (reply?.record) start(reply.captureInputValues);
      })
      .catch(() => undefined);
  },
});
