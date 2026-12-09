export function isHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const protocol = new URL(url).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function recordableReason(url: string, webUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "This tab has no http(s) URL";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "chrome:// pages cannot be recorded";
  }
  if (parsed.hostname === "chromewebstore.google.com") return "The Chrome Web Store cannot be recorded";
  try {
    const home = new URL(webUrl);
    if (parsed.origin === home.origin && parsed.pathname.startsWith("/r/")) {
      return "The Pangash viewer is not recorded";
    }
  } catch {
    return "WEB_URL is not a valid URL";
  }
  return null;
}
