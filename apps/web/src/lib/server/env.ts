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

export function fixtureMode(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.PANGASH_FIXTURE_MODE === "1";
}
