import type { AttachmentKind, RoastAttachment } from "../../src/entities/roast/empirical-outcome";
import type { ArtifactStore } from "./artifact-store-boundary";
import { EmpiricalRefusal, type createEmpiricalService } from "./service";
import type { AwaitableMethods } from "../awaitable";

type EmpiricalService = ReturnType<typeof createEmpiricalService>;

/** Anything larger is a screenshot of something other than a roast curve. */
export const MAX_ARTIFACT_BYTES = 12 * 1024 * 1024;

export interface AttachmentUpload {
  roastId: string;
  kind: AttachmentKind;
  fileName: string;
  mediaType: string;
  bytes: Uint8Array;
  taskId?: string;
}

/**
 * Bytes first, then the row — and the row's failure undoes the bytes.
 *
 * The two orders fail differently and only one of them fails safely:
 *
 *   metadata → bytes   a crash between them leaves a record that LOOKS like a
 *                      stored artifact and resolves to nothing. Every reader
 *                      downstream believes it.
 *   bytes → metadata   a crash between them leaves an unreferenced file. That
 *                      is invisible, harmless, and cleaned up below anyway.
 *
 * So this writes the file, then inserts the row. Local storage can delete a
 * newly-created file if the insert refuses. Distributed content-addressed
 * storage may retain the object: another request can adopt the hash between
 * PUT and refusal, and a harmless orphan is safer than deleting referenced
 * evidence. The store reports whether immediate rollback deletion is safe.
 *
 * There is deliberately no pretend distributed transaction between metadata
 * and bytes; each store chooses the rollback action its concurrency model can
 * actually guarantee.
 */
export const storeAttachment = async (
  dependencies: {
    service: AwaitableMethods<EmpiricalService>;
    store: ArtifactStore;
    now?: () => string;
  },
  upload: AttachmentUpload,
): Promise<RoastAttachment> => {
  const now = dependencies.now ?? (() => new Date().toISOString());
  const fileName = upload.fileName.trim();
  if (fileName === "")
    throw new EmpiricalRefusal("An attachment needs a file name.");
  if (upload.bytes.byteLength === 0)
    throw new EmpiricalRefusal("That file is empty.");
  if (upload.bytes.byteLength > MAX_ARTIFACT_BYTES)
    throw new EmpiricalRefusal("That file is over 12 MB.");

  const stored = await dependencies.store.put(upload.bytes);
  try {
    return await dependencies.service.attach(
      {
        roastId: upload.roastId,
        kind: upload.kind,
        // METADATA ONLY. The bytes live under `storageKey`, which the store
        // generated, so this string is never resolved against a filesystem.
        fileName,
        mediaType: upload.mediaType.trim() || "application/octet-stream",
        // The server's count of what it actually received, never the client's
        // claim about it.
        byteSize: stored.byteSize,
        contentHash: stored.contentHash,
        createdAt: now(),
        importedAt: null,
        // An artifact the roaster attached themselves. It is a REFERENCE:
        // nothing parses it, and no measurement is derived from it.
        sourceClassification: "REAL_ARTIFACT",
        storageKey: stored.storageKey,
      },
      upload.taskId,
    );
  } catch (error) {
    if (stored.created && stored.rollbackDeletionSafe)
      await dependencies.store.remove(stored.storageKey);
    throw error;
  }
};

/**
 * The bytes back out again, byte for byte.
 *
 * A row whose `storageKey` is null is a historical import that never had a
 * file. Saying so is better than a 404 that reads as "this artifact is lost".
 */
export const readAttachment = async (
  dependencies: {
    service: { attachment(id: string): RoastAttachment | null | Promise<RoastAttachment | null> };
    store: ArtifactStore;
  },
  attachmentId: string,
): Promise<{ attachment: RoastAttachment; bytes: Uint8Array }> => {
  const attachment = await dependencies.service.attachment(attachmentId);
  if (!attachment) throw new EmpiricalRefusal(`No attachment ${attachmentId}.`);
  if (attachment.storageKey === null)
    throw new EmpiricalRefusal(
      `Attachment ${attachmentId} has metadata but no stored file.`,
    );
  return { attachment, bytes: await dependencies.store.read(attachment.storageKey) };
};
