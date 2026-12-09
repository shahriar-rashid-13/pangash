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
  status?: "recording" | "ready" | "failed";
}

const RECENT_LIMIT = 10;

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

export async function readRecent(): Promise<SavedRecording[]> {
  const current = await chrome.storage.local.get({ recent: [] as SavedRecording[] });
  return current.recent as SavedRecording[];
}

export async function rememberRecording(entry: SavedRecording): Promise<SavedRecording[]> {
  const current = await readRecent();
  const recent = [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, RECENT_LIMIT);
  await chrome.storage.local.set({ recent });
  return recent;
}

export async function updateRecent(id: string, patch: Partial<SavedRecording>): Promise<void> {
  const current = await readRecent();
  await chrome.storage.local.set({ recent: current.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
}

export async function forgetRecording(id: string): Promise<void> {
  const current = await readRecent();
  await chrome.storage.local.set({ recent: current.filter((item) => item.id !== id) });
}
