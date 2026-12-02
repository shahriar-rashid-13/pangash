import { LIMITS, type AssetKind } from "@pangash/schema";
import { HttpError } from "./errors";

export function extensionFor(contentType: string): string {
  const mime = contentType.toLowerCase();
  if (mime.includes("webm")) return ".webm";
  if (mime.includes("mp4")) return ".mp4";
  if (mime.includes("png")) return ".png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return ".jpg";
  if (mime.includes("webp")) return ".webp";
  if (mime.startsWith("text/") || mime.includes("json") || mime.includes("xml")) return ".txt";
  return ".bin";
}

export function assetObjectKey(recordingId: string, kind: AssetKind, assetId: string, contentType: string): string {
  const ext = extensionFor(contentType);
  switch (kind) {
    case "video-segment":
      return `rec/${recordingId}/video/${assetId}${ext}`;
    case "video-poster":
      return `rec/${recordingId}/poster/${assetId}.jpg`;
    case "screenshot":
      return `rec/${recordingId}/shots/${assetId}${ext}`;
    case "screenshot-thumb":
      return `rec/${recordingId}/shots/${assetId}.thumb.jpg`;
    case "screenshot-rendered":
      return `rec/${recordingId}/shots/${assetId}.rendered.png`;
    case "network-body":
      return `rec/${recordingId}/bodies/${assetId}.txt`;
    default:
      throw new HttpError(400, "invalid_body", "Unknown asset kind");
  }
}

export function maxBytesFor(kind: AssetKind, deployMode: boolean): number {
  if (kind === "video-segment") return deployMode ? LIMITS.deployMaxVideoBytes : LIMITS.maxVideoBytes;
  if (kind === "network-body") return LIMITS.maxBodyBytes;
  return LIMITS.maxScreenshotBytes;
}
