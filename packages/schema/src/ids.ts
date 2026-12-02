import { nanoid } from "nanoid";

/** 24-char URL-safe id. The golden fixture id is the published exception (23 chars). */
export function newRecordingId(): string {
  return nanoid(24);
}

export function newEditToken(): string {
  return nanoid(32);
}
