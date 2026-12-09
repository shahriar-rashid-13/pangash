import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, readSettings, saveSettings, type ExtensionSettings } from "../../lib/settings";

export function Options() {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [note, setNote] = useState("");

  useEffect(() => {
    void readSettings().then(setSettings);
  }, []);

  async function save() {
    await saveSettings(settings);
    setNote("Saved");
  }

  async function testConnection() {
    setNote("Testing…");
    try {
      const health = await fetch(`${settings.webUrl}/api/v1/health`);
      if (!health.ok) throw new Error(`Health ${health.status}`);
      const created = await fetch(`${settings.webUrl}/api/v1/recordings`, {
        method: "POST",
        headers: { authorization: `Bearer ${settings.ingestKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          schemaVersion: "1.0.0",
          kind: "screenshot",
          source: "extension",
          title: "Connection test",
          startedAtEpochMs: Date.now(),
          page: { url: settings.webUrl },
          device: {
            userAgent: navigator.userAgent,
            browser: { name: "Chrome", version: "0" },
            os: { name: "Windows" },
            viewport: { width: 1, height: 1, dpr: 1 },
            language: "en",
            timezone: "UTC",
          },
          extension: { version: "0.1.0", captureMode: "tab-screenshot" },
        }),
      });
      if (!created.ok) throw new Error(`Create ${created.status}`);
      setNote("Connection works. A test recording was created.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Connection failed");
    }
  }

  return (
    <main style={{ maxWidth: 520, margin: "24px auto", fontFamily: "sans-serif" }}>
      <h1 style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <img src="/pangash-logo.png" alt="" width={32} height={32} />
        Pangash
      </h1>
      <label>WEB_URL<br /><input value={settings.webUrl} onChange={(event) => setSettings({ ...settings, webUrl: event.target.value })} style={{ width: "100%" }} /></label>
      <label>INGEST_KEY<br /><input value={settings.ingestKey} onChange={(event) => setSettings({ ...settings, ingestKey: event.target.value })} style={{ width: "100%" }} /></label>
      <label><input type="checkbox" checked={settings.captureBodies} onChange={(event) => setSettings({ ...settings, captureBodies: event.target.checked })} /> Capture network bodies</label>
      <label>
        Input values
        <select value={settings.captureInputValues} onChange={(event) => setSettings({ ...settings, captureInputValues: event.target.value === "none" ? "none" : "safe" })}>
          <option value="safe">safe</option>
          <option value="none">none</option>
        </select>
      </label>
      <label><input type="checkbox" checked={settings.recordAudio} onChange={(event) => setSettings({ ...settings, recordAudio: event.target.checked })} /> Record tab audio</label>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" onClick={() => void save()}>Save</button>
        <button type="button" onClick={() => void testConnection()}>Test connection</button>
      </div>
      <p>{note}</p>
    </main>
  );
}
