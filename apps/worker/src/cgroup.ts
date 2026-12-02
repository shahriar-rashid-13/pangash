import { readFileSync } from "node:fs";

export interface CgroupSample {
  cpuPercent: number;
  memoryMb: number;
  memoryLimitMb: number;
  pids?: number;
}

let lastCpu: { usec: number; at: number } | undefined;

export function readCgroupSample(): CgroupSample {
  const memoryBytes = readNumber(["/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory/memory.usage_in_bytes"]);
  const limitRaw = readText(["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]);
  const memoryLimitBytes = limitRaw && limitRaw !== "max" ? Number(limitRaw) : 2 * 1024 * 1024 * 1024;
  const pids = readNumber(["/sys/fs/cgroup/pids.current", "/sys/fs/cgroup/pids/pids.current"]);
  const cpu = readText(["/sys/fs/cgroup/cpu.stat"]);
  const usage = cpu ? Number(/usage_usec\s+(\d+)/.exec(cpu)?.[1] ?? "0") : 0;
  const now = Date.now();
  let cpuPercent = 0;
  if (lastCpu && usage > 0) {
    const deltaUse = usage - lastCpu.usec;
    const deltaWall = Math.max(1, (now - lastCpu.at) * 1000);
    cpuPercent = Math.max(0, Math.min(400, (deltaUse / deltaWall) * 100));
  }
  if (usage > 0) lastCpu = { usec: usage, at: now };
  const memoryMb = memoryBytes !== undefined ? memoryBytes / (1024 * 1024) : process.memoryUsage().rss / (1024 * 1024);
  const memoryLimitMb = Number.isFinite(memoryLimitBytes) && memoryLimitBytes > 0 ? memoryLimitBytes / (1024 * 1024) : 2048;
  return {
    cpuPercent: Math.round(cpuPercent * 10) / 10,
    memoryMb: Math.round(memoryMb),
    memoryLimitMb: Math.round(memoryLimitMb),
    pids,
  };
}

function readText(paths: string[]): string | undefined {
  for (const file of paths) {
    try {
      return readFileSync(file, "utf8").trim();
    } catch {
      continue;
    }
  }
  return undefined;
}

function readNumber(paths: string[]): number | undefined {
  const text = readText(paths);
  if (!text) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}
