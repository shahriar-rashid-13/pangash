import type { EventQuery } from "@pangash/db";
import { HttpError } from "./errors";

export function parseEventQuery(url: URL): EventQuery {
  const types = url.searchParams.get("types")?.split(",").map((item) => item.trim()).filter(Boolean);
  const limitRaw = Number(url.searchParams.get("limit") ?? "200");
  const limit = Number.isFinite(limitRaw) ? Math.min(2000, Math.max(1, Math.floor(limitRaw))) : 200;
  const num = (name: string) => {
    const raw = url.searchParams.get(name);
    if (raw === null || raw === "") return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const q = url.searchParams.get("q");
  return {
    types: types && types.length > 0 ? types : undefined,
    after: num("after"),
    limit,
    tFrom: num("tFrom"),
    tTo: num("tTo"),
    q: q || undefined,
  };
}

export function parseWhich(url: URL): "request" | "response" {
  const which = url.searchParams.get("which") ?? "response";
  if (which !== "request" && which !== "response") {
    throw new HttpError(400, "invalid_query", "which must be request or response");
  }
  return which;
}
