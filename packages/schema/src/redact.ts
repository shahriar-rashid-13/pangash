import {
  DEFAULT_REDACTED_HEADERS,
  DEFAULT_REDACTED_QUERY_PARAMS,
  LIMITS,
  REDACTED,
  SENSITIVE_FIELD_PATTERNS,
  type HeaderMap,
  type JsonValue,
  type NetworkBody,
  type PangashEvent,
} from "./index";

export function isSensitiveFieldName(name: string): boolean {
  return SENSITIVE_FIELD_PATTERNS.some((pattern) => pattern.test(name));
}

export function redactHeaders(
  headers: HeaderMap,
  extra: readonly string[] = [],
): { headers: HeaderMap; redactions: string[] } {
  const blocked = new Set(
    [...DEFAULT_REDACTED_HEADERS, ...extra].map((name) => name.toLowerCase()),
  );
  const out: HeaderMap = {};
  const redactions: string[] = [];
  for (const [rawKey, value] of Object.entries(headers)) {
    const key = rawKey.toLowerCase();
    if (blocked.has(key)) {
      out[key] = REDACTED;
      redactions.push(key);
    } else {
      out[key] = value;
    }
  }
  return { headers: out, redactions };
}

export function redactUrl(
  raw: string,
  extra: readonly string[] = [],
): { url: string; redactions: string[] } {
  const blocked = new Set(
    [...DEFAULT_REDACTED_QUERY_PARAMS, ...extra].map((name) => name.toLowerCase()),
  );
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: raw, redactions: [] };
  }
  const redactions: string[] = [];
  for (const key of [...parsed.searchParams.keys()]) {
    if (blocked.has(key.toLowerCase())) {
      parsed.searchParams.set(key, REDACTED);
      redactions.push(`query:${key.toLowerCase()}`);
    }
  }
  return { url: parsed.toString(), redactions };
}

export function redactJson(value: JsonValue): { value: JsonValue; redactions: string[] } {
  const redactions: string[] = [];
  const walk = (current: JsonValue): JsonValue => {
    if (Array.isArray(current)) return current.map((item) => walk(item));
    if (current !== null && typeof current === "object") {
      const out: { [key: string]: JsonValue } = {};
      for (const [key, child] of Object.entries(current)) {
        if (isSensitiveFieldName(key)) {
          out[key] = REDACTED;
          redactions.push(`body:${key}`);
        } else {
          out[key] = walk(child);
        }
      }
      return out;
    }
    return current;
  };
  return { value: walk(value), redactions };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function redactBody(body: NetworkBody | undefined): {
  body: NetworkBody | undefined;
  redactions: string[];
} {
  if (!body?.text) return { body, redactions: [] };
  const mime = (body.mimeType ?? "").toLowerCase();
  const trimmed = body.text.trim();
  if (mime.includes("json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(body.text) as JsonValue;
      const redacted = redactJson(parsed);
      if (redacted.redactions.length === 0) return { body, redactions: [] };
      return {
        body: { ...body, text: JSON.stringify(redacted.value) },
        redactions: redacted.redactions,
      };
    } catch {
      return { body, redactions: [] };
    }
  }
  if (mime.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(body.text);
    const redactions: string[] = [];
    for (const key of [...params.keys()]) {
      if (isSensitiveFieldName(key)) {
        params.set(key, REDACTED);
        redactions.push(`body:${key}`);
      }
    }
    if (redactions.length === 0) return { body, redactions: [] };
    return { body: { ...body, text: params.toString() }, redactions };
  }
  return { body, redactions: [] };
}

export function redactEvent<T extends PangashEvent>(event: T): T {
  if (event.type === "console") {
    if (event.text.length <= LIMITS.consoleTextMaxChars) return event;
    return {
      ...event,
      text: event.text.slice(0, LIMITS.consoleTextMaxChars),
      truncated: true,
    } as T;
  }

  if (event.type === "network") {
    const requestHeaders = redactHeaders(event.request.headers);
    const url = redactUrl(event.url);
    const requestBody = redactBody(event.request.body);
    const responseHeaders = event.response
      ? redactHeaders(event.response.headers)
      : undefined;
    const responseBody = redactBody(event.response?.body);
    let host = event.host;
    try {
      host = new URL(url.url).host;
    } catch {
      host = event.host;
    }
    const redactions = unique([
      ...(event.redactions ?? []),
      ...requestHeaders.redactions,
      ...url.redactions,
      ...requestBody.redactions,
      ...(responseHeaders?.redactions ?? []),
      ...responseBody.redactions,
    ]);
    return {
      ...event,
      url: url.url,
      host,
      request: {
        ...event.request,
        headers: requestHeaders.headers,
        body: requestBody.body,
      },
      response: event.response
        ? {
            ...event.response,
            headers: responseHeaders?.headers ?? event.response.headers,
            body: responseBody.body,
          }
        : undefined,
      redactions: redactions.length > 0 ? redactions : event.redactions,
    } as T;
  }

  if (event.type === "action" && event.value && event.value.masked !== true) {
    const sensitive = [event.target?.inputType, event.target?.name, event.target?.id, event.target?.label, event.value.inputType]
      .some((part) => part !== undefined && isSensitiveFieldName(part));
    if (sensitive) {
      const { text: _text, ...rest } = event.value;
      return { ...event, value: { ...rest, masked: true } } as T;
    }
  }

  return event;
}
