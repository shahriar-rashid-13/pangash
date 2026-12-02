const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

export function utf8Size(text: string): number {
  return encoder.encode(text).byteLength;
}

/** Keep the leading bytes of a string. `sizeBytes` is the original size. */
export function clipUtf8(text: string, maxBytes: number): { text: string; sizeBytes: number; truncated: boolean } {
  const bytes = encoder.encode(text);
  if (bytes.byteLength <= maxBytes) {
    return { text, sizeBytes: bytes.byteLength, truncated: false };
  }
  let end = maxBytes;
  while (end > 0 && (bytes[end - 1]! & 0xc0) === 0x80) end -= 1;
  if (end > 0 && bytes[end - 1]! >= 0xc0) end -= 1;
  return { text: decoder.decode(bytes.slice(0, Math.max(0, end))), sizeBytes: bytes.byteLength, truncated: true };
}
