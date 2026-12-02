import { createDb } from "@pangash/db";
import { createBlobStoreFromEnv, resolveBlobDir } from "@pangash/storage";
import { readEnv } from "./env";
import { createRecordingService, type RecordingService } from "./service";

export interface AppContext {
  service: RecordingService;
  blobRoot: string;
  blobSecret: string;
}

let pending: Promise<AppContext> | null = null;

export function getContext(): Promise<AppContext> {
  if (!pending) {
    pending = (async () => {
      const env = readEnv();
      const service = createRecordingService({
        db: createDb(),
        blobs: await createBlobStoreFromEnv(),
        env,
      });
      return {
        service,
        blobRoot: resolveBlobDir(process.env.BLOB_DIR, process.cwd()),
        blobSecret: env.blobSigningSecret,
      };
    })().catch((error: unknown) => {
      pending = null;
      throw error;
    });
  }
  return pending;
}
