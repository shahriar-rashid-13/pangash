import { installActionRecorder } from "./action-recorder";

const options = (globalThis as { __pangashOptions?: { captureInputValues?: "safe" | "none" } }).__pangashOptions ?? {};
installActionRecorder((payload) => {
  const binding = (globalThis as { __pangashEmit?: (value: string) => void }).__pangashEmit;
  if (typeof binding === "function") binding(JSON.stringify(payload));
}, options);
