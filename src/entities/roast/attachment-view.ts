import { attachmentContentPath } from "../../shared/api/contracts";
import type { RoastAttachment } from "./empirical-outcome";

/**
 * An attachment as the wire sees it.
 *
 * The storage key STOPS HERE. A client never needs to know where bytes live —
 * it needs to know whether it can fetch them and from which route — and a
 * locator that never leaves the server cannot be echoed into a URL, a filename
 * or a rendered page.
 *
 * Null `contentUrl` means metadata with no stored file, which is what a
 * historical import looks like and is a different fact from a failed upload.
 */
export const attachmentView = (attachment: RoastAttachment) => {
  const { storageKey, ...wire } = attachment;
  return {
    ...wire,
    contentUrl: storageKey === null ? null : attachmentContentPath(attachment.id),
  };
};
