import type { AttachmentKind, RoastAttachment } from "../../src/entities/roast/empirical-outcome";
import type { ArtifactStore } from "./artifact-store";
import { EmpiricalRefusal, type createEmpiricalService } from "./service";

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
 * So this writes the file, inserts the row, and deletes the file if the insert
 * refuses. The delete is skipped when the store reports the bytes were already
 * there: those belong to an earlier attachment and are not ours to remove.
 *
 * This is a local filesystem beside a local SQLite file. It does not need, and
 * deliberately does not get, a distributed transaction.
 */
export const storeAttachment = async (
  dependencies: {
    service: EmpiricalService;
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
    return dependencies.service.attach(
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
    if (stored.created) await dependencies.store.remove(stored.storageKey);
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
  dependencies: { service: { attachment(id: string): RoastAttachment | null }; store: ArtifactStore },
  attachmentId: string,
): Promise<{ attachment: RoastAttachment; bytes: Uint8Array }> => {
  const attachment = dependencies.service.attachment(attachmentId);
  if (!attachment) throw new EmpiricalRefusal(`No attachment ${attachmentId}.`);
  if (attachment.storageKey === null)
    throw new EmpiricalRefusal(
      `Attachment ${attachmentId} has metadata but no stored file.`,
    );
  return { attachment, bytes: await dependencies.store.read(attachment.storageKey) };
};
