export interface ExtensionSettings {
  webUrl: string;
  ingestKey: string;
  captureBodies: boolean;
  captureInputValues: "safe" | "none";
  recordAudio: boolean;
}

export interface SavedRecording {
  id: string;
  title: string;
  url: string;
  editToken: string;
  at: number;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  webUrl: "http://localhost:3847",
  ingestKey: "",
  captureBodies: true,
  captureInputValues: "safe",
  recordAudio: false,
};

export async function readSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.local.get({ ...DEFAULT_SETTINGS });
  return {
    webUrl: String(stored.webUrl || DEFAULT_SETTINGS.webUrl).replace(/\/$/, ""),
    ingestKey: String(stored.ingestKey || ""),
    captureBodies: stored.captureBodies !== false,
    captureInputValues: stored.captureInputValues === "none" ? "none" : "safe",
    recordAudio: stored.recordAudio === true,
  };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await chrome.storage.local.set(settings);
}

export async function rememberRecording(entry: SavedRecording): Promise<SavedRecording[]> {
  const current = await chrome.storage.local.get({ recent: [] as SavedRecording[] });
  const recent = [entry, ...(current.recent as SavedRecording[])].slice(0, 5);
  await chrome.storage.local.set({ recent });
  return recent;
}

export async function readRecent(): Promise<SavedRecording[]> {
  const current = await chrome.storage.local.get({ recent: [] as SavedRecording[] });
  return current.recent as SavedRecording[];
}
