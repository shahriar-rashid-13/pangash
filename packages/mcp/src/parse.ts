/** Accept a bare recording id or any URL that contains `/r/{id}`. */
export function parseRecordingRef(recording: string): string {
  const trimmed = recording.trim();
  if (!trimmed) throw new Error("recording is required");
  try {
    const url = new URL(trimmed);
    const match = /\/r\/([^/?#]+)/.exec(url.pathname);
    if (match?.[1]) return decodeURIComponent(match[1]);
  } catch {
    // not a URL — treat as bare id
  }
  const pathMatch = /(?:^|\/)r\/([^/?#]+)/.exec(trimmed);
  if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
  if (/^[A-Za-z0-9_-]{16,64}$/.test(trimmed)) return trimmed;
  throw new Error(`Cannot parse recording id from: ${trimmed.slice(0, 120)}`);
}
