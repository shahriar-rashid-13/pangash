export function toCurl(input: { method: string; url: string; headers?: Record<string, string>; body?: string }): string {
  const headers = Object.entries(input.headers ?? {})
    .map(([name, value]) => `-H ${JSON.stringify(`${name}: ${value}`)}`)
    .join(" ");
  const data = input.body ? `--data ${JSON.stringify(input.body)}` : "";
  return [`curl ${JSON.stringify(input.url)}`, `-X ${input.method}`, headers, data].filter(Boolean).join(" ");
}
