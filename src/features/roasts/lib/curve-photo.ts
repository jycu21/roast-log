/**
 * Attaching a roast-curve photo.
 *
 * The design's quick entry is built around one act: log the bean, photograph
 * the curve on the machine's screen, walk away. Everything measurable waits
 * until cupping. So the photo is not a nice-to-have on this form — it is the
 * form's reason to exist.
 *
 * WHAT IS LEFT HERE IS THE REJECTION RULE, and only that. The upload itself is
 * now a real one: POST to the roast's artifacts, bytes stored on the server,
 * metadata in the database. The old `uploadCurvePhoto` handed back a `blob:`
 * URL that rendered exactly like a stored artifact and died with the tab, which
 * is the one failure this screen cannot afford — a roaster believing they have
 * a picture of a roast they cannot photograph twice.
 *
 * The picture stays a REFERENCE either way. Nothing reads a curve off it.
 */

/** Anything larger is a screenshot of something other than a roast curve. */
export const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

export function photoRejection(file: File): string | null {
  if (!file.type.startsWith("image/")) return "That is not an image.";
  if (file.size > MAX_PHOTO_BYTES) return "That photo is over 12 MB.";
  return null;
}
