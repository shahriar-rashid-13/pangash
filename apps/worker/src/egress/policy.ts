export interface AllowRule {
  host: string;
  port: number;
}

export type EgressMode = "public-only" | "allowlist";

export function parseAllowlist(raw: string | undefined): AllowRule[] {
  if (!raw) return [];
  const rules: AllowRule[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/.exec(trimmed);
    if (!match) continue;
    const host = (match[1] ?? match[2] ?? "").toLowerCase();
    const port = Number(match[3]);
    if (host && port > 0 && port < 65536) rules.push({ host, port });
  }
  return rules;
}

export function decideTarget(input: {
  host: string;
  port: number;
  resolvedIps: string[];
  mode: EgressMode;
  allowlist: readonly AllowRule[];
}): { allow: boolean; reason: string; connectIp?: string } {
  const host = input.host.trim().toLowerCase().replace(/\.$/, "");
  const listed = input.allowlist.some((rule) => rule.host === host && rule.port === input.port);
  if (listed) {
    const connectIp = input.resolvedIps[0] ?? normalizeIp(host) ?? host;
    return { allow: true, reason: "allowlist", connectIp };
  }
  if (input.mode === "allowlist") return { allow: false, reason: "not-on-allowlist" };
  if (isBlockedName(host)) return { allow: false, reason: "blocked-name" };
  const literal = normalizeIp(host);
  const ips = literal ? [literal] : input.resolvedIps.map((ip) => normalizeIp(ip) ?? ip);
  if (ips.length === 0) return { allow: false, reason: "no-address" };
  for (const ip of ips) {
    if (isBlockedIp(ip)) return { allow: false, reason: `blocked-ip:${ip}` };
  }
  return { allow: true, reason: "public", connectIp: ips[0] };
}

export function isBlockedName(host: string): boolean {
  const name = host.toLowerCase();
  return name === "localhost" || name.endsWith(".localhost") || name === "internal" || name.endsWith(".internal");
}

/** Turn dotted, octal, hex, and decimal IPv4 spellings into dotted decimal. IPv6 is lower-cased. */
export function normalizeIp(host: string): string | null {
  const value = host.trim().toLowerCase();
  if (value.includes(":")) {
    if (!/^[0-9a-f:]+$/.test(value)) return null;
    return value;
  }
  const v4 = parseIPv4(value);
  if (v4 === null) return null;
  return [(v4 >>> 24) & 255, (v4 >>> 16) & 255, (v4 >>> 8) & 255, v4 & 255].join(".");
}

export function isBlockedIp(ip: string): boolean {
  if (ip.includes(":")) {
    const value = ip.toLowerCase();
    if (value === "::1" || value === "0:0:0:0:0:0:0:1") return true;
    if (value.startsWith("fe80:")) return true;
    const head = Number.parseInt(value.split(":")[0] || "0", 16);
    if ((head & 0xfe00) === 0xfc00) return true;
    return false;
  }
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 127) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function parseIPv4(host: string): number | null {
  if (!/^[0-9.x]+$/i.test(host) && !/^0x[0-9a-f]+$/i.test(host)) {
    if (host.includes(".") && /^[0-9a-fx.]+$/i.test(host)) {
      /* dotted forms fall through */
    } else if (!host.includes(".")) return null;
    else return null;
  }
  const parts = host.split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!part) return null;
    const parsed = parsePart(part);
    if (parsed === null) return null;
    nums.push(parsed);
  }
  if (nums.length === 1) return nums[0]! <= 0xffffffff ? nums[0]! : null;
  const widths = nums.length === 2 ? [8, 24] : nums.length === 3 ? [8, 8, 16] : [8, 8, 8, 8];
  for (let i = 0; i < nums.length; i += 1) {
    const max = widths[i] === 24 ? 0xffffff : widths[i] === 16 ? 0xffff : 0xff;
    if (nums[i]! > max) return null;
  }
  if (nums.length === 2) return ((nums[0]! << 24) | nums[1]!) >>> 0;
  if (nums.length === 3) return ((nums[0]! << 24) | (nums[1]! << 16) | nums[2]!) >>> 0;
  return ((nums[0]! << 24) | (nums[1]! << 16) | (nums[2]! << 8) | nums[3]!) >>> 0;
}

function parsePart(part: string): number | null {
  if (/^0x[0-9a-f]+$/i.test(part)) return Number.parseInt(part, 16);
  if (/^0[0-7]+$/.test(part)) return Number.parseInt(part, 8);
  if (/^\d+$/.test(part)) return Number.parseInt(part, 10);
  return null;
}
