import { readConsole, readNetwork, readDomIndex, readScreenshots } from "../artifacts/store";
import { getSession } from "../db";

export function buildSessionSummary(sessionId: string): {
  sessionId: string;
  title: string;
  targetUrl: string;
  status: string;
  headline: string;
  errors: Array<{ level: string; text: string; ts: string }>;
  failedRequests: Array<{
    method?: string;
    url?: string;
    status?: number;
    errorText?: string;
    ts: string;
  }>;
  counts: {
    console: number;
    network: number;
    dom: number;
    screenshots: number;
  };
} | null {
  const session = getSession(sessionId);
  if (!session) return null;

  const consoleEntries = readConsole(sessionId);
  const networkEntries = readNetwork(sessionId);

  const errors = consoleEntries
    .filter((e) => e.level === "error" || e.level === "assert")
    .slice(0, 20)
    .map((e) => ({ level: e.level, text: e.text, ts: e.ts }));

  const failedRequests = networkEntries
    .filter((e) => {
      if (e.phase === "loadingFailed") return true;
      if (e.phase === "response" && typeof e.status === "number" && e.status >= 400) {
        return true;
      }
      return false;
    })
    .slice(0, 20)
    .map((e) => ({
      method: e.method,
      url: e.url,
      status: e.status,
      errorText: e.errorText,
      ts: e.ts,
    }));

  const headlineParts: string[] = [];
  if (errors.length) headlineParts.push(`${errors.length} console error(s)`);
  if (failedRequests.length) headlineParts.push(`${failedRequests.length} failed request(s)`);
  if (!headlineParts.length) headlineParts.push("No console errors or failed requests recorded");

  return {
    sessionId: session.id,
    title: session.title,
    targetUrl: session.targetUrl,
    status: session.status,
    headline: headlineParts.join("; "),
    errors,
    failedRequests,
    counts: {
      console: consoleEntries.length,
      network: networkEntries.length,
      dom: readDomIndex(sessionId).length,
      screenshots: readScreenshots(sessionId).length,
    },
  };
}
