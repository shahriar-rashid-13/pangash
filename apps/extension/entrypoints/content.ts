import { installActionRecorder } from "@pangash/capture-core/page";

export default defineContentScript({
  matches: ["http://*/*", "https://*/*"],
  allFrames: true,
  runAt: "document_start",
  main() {
    const marker = "__pangashActionRecorder";
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type !== "recorder-start") return;
      const root = globalThis as typeof globalThis & { [marker]?: boolean };
      if (!root[marker]) {
        root[marker] = true;
        installActionRecorder(
          (payload) => {
            chrome.runtime.sendMessage({ type: "action", payload });
          },
          { captureInputValues: message.captureInputValues === "none" ? "none" : "safe" },
        );
      }
      sendResponse({ ok: true });
    });
  },
});
