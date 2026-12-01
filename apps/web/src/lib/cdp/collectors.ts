import CDP from "chrome-remote-interface";
import {
  appendConsole,
  appendNetwork,
  redactHeaders,
  saveDomSnapshot,
  saveScreenshot,
} from "../artifacts/store";

type CdpClient = Awaited<ReturnType<typeof CDP>>;

export interface CollectorHandle {
  stop: () => Promise<void>;
}

function remoteObjectToText(obj: { type?: string; value?: unknown; description?: string } | undefined): string {
  if (!obj) return "";
  if (obj.value !== undefined) {
    try {
      return typeof obj.value === "string" ? obj.value : JSON.stringify(obj.value);
    } catch {
      return String(obj.value);
    }
  }
  return obj.description ?? obj.type ?? "";
}

export async function startCollectors(opts: {
  sessionId: string;
  cdpPort: number;
  targetUrl: string;
}): Promise<CollectorHandle> {
  const client: CdpClient = await CDP({ host: "127.0.0.1", port: opts.cdpPort });
  const { Network, Page, Runtime, Log, DOM } = client;

  await Promise.all([
    Network.enable(),
    Page.enable(),
    Runtime.enable(),
    Log.enable(),
    DOM.enable(),
  ]);

  const requestMeta = new Map<string, { method: string; url: string }>();

  Runtime.consoleAPICalled((event) => {
    const text = (event.args ?? []).map((arg) => remoteObjectToText(arg)).join(" ");
    appendConsole(opts.sessionId, {
      level: event.type ?? "log",
      text,
      url: event.stackTrace?.callFrames?.[0]?.url,
      lineNumber: event.stackTrace?.callFrames?.[0]?.lineNumber,
      source: "consoleAPI",
    });
  });

  Log.entryAdded((event) => {
    const entry = event.entry;
    appendConsole(opts.sessionId, {
      level: entry.level ?? "log",
      text: entry.text ?? "",
      url: entry.url,
      lineNumber: entry.lineNumber,
      source: entry.source ?? "log",
    });
  });

  Network.requestWillBeSent((event) => {
    requestMeta.set(event.requestId, {
      method: event.request.method,
      url: event.request.url,
    });
    appendNetwork(opts.sessionId, {
      phase: "request",
      requestId: event.requestId,
      method: event.request.method,
      url: event.request.url,
      headers: redactHeaders(event.request.headers as Record<string, string>),
    });
  });

  Network.responseReceived((event) => {
    const meta = requestMeta.get(event.requestId);
    appendNetwork(opts.sessionId, {
      phase: "response",
      requestId: event.requestId,
      method: meta?.method,
      url: event.response.url ?? meta?.url,
      status: event.response.status,
      mimeType: event.response.mimeType,
      headers: redactHeaders(event.response.headers as Record<string, string>),
    });
  });

  Network.loadingFailed((event) => {
    const meta = requestMeta.get(event.requestId);
    appendNetwork(opts.sessionId, {
      phase: "loadingFailed",
      requestId: event.requestId,
      method: meta?.method,
      url: meta?.url,
      errorText: event.errorText,
    });
  });

  // Navigate (or reload) to the target so collectors see the failing page traffic.
  await Page.navigate({ url: opts.targetUrl });
  await Page.loadEventFired();

  // Allow inline scripts + short async fetches (fixture 404) to land.
  await new Promise((r) => setTimeout(r, 3000));

  let stopped = false;

  return {
    stop: async () => {
      if (stopped) return;
      stopped = true;
      try {
        const shot = await Page.captureScreenshot({ format: "png", fromSurface: true });
        saveScreenshot(opts.sessionId, shot.data, "final");
      } catch {
        // screenshot optional if page crashed
      }
      try {
        const { root } = await DOM.getDocument({ depth: -1, pierce: true });
        saveDomSnapshot(opts.sessionId, root);
      } catch {
        // dom optional
      }
      try {
        await client.close();
      } catch {
        // ignore
      }
    },
  };
}
