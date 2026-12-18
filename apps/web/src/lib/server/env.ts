export interface AppEnv {
  ingestKey: string;
  mcpToken: string;
  publicWebUrl: string;
  teamPassphrase: string;
  blobSigningSecret: string;
  deployMode: boolean;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  return {
    ingestKey: source.INGEST_KEY ?? "",
    mcpToken: source.MCP_TOKEN ?? "",
    publicWebUrl: (source.PUBLIC_WEB_URL ?? "http://localhost:3847").replace(/\/$/, ""),
    teamPassphrase: source.TEAM_PASSPHRASE ?? "pangash",
    blobSigningSecret: source.BLOB_SIGNING_SECRET ?? "",
    deployMode: source.DEPLOY_MODE === "1",
  };
}

/**
 * Public base URL when Pangash is shared through a tunnel or port-forward
 * (`pangash run --share` sets PANGASH_PUBLIC_URL). Read at request time, so no rebuild is needed.
 * Returns the URL origin, or null when unset or not an http(s) URL.
 */
export function publicUrl(source: Record<string, string | undefined> = process.env): string | null {
  const raw = source.PANGASH_PUBLIC_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function fixtureMode(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.PANGASH_FIXTURE_MODE === "1";
}
