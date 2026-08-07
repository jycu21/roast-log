/**
 * Attaching a roast-curve photo.
 *
 * The design's quick entry is built around one act: log the bean, photograph
 * the curve on the machine's screen, walk away. Everything measurable waits
 * until cupping. So the photo is not a nice-to-have on this form — it is the
 * form's reason to exist.
 *
 * There is no upload endpoint yet. The API design puts one behind a presigned
 * PUT to R2: the Worker signs a URL, the browser PUTs the file straight to the
 * bucket, and the resulting object URL comes back as the roast's
 * `curvePhotoUrl`. Until that Worker exists this hands back a `blob:` URL,
 * which the detail pane renders exactly like a real one and which dies with
 * the tab — the same deal as everything else the MSW mock stands in for.
 *
 * This is the ONLY place a File becomes a URL, so swapping it for the real
 * upload is a one-function change.
 */

/** Anything larger is a screenshot of something other than a roast curve. */
export const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

export function photoRejection(file: File): string | null {
  if (!file.type.startsWith("image/")) return "That is not an image.";
  if (file.size > MAX_PHOTO_BYTES) return "That photo is over 12 MB.";
  return null;
}

export function uploadCurvePhoto(file: File): Promise<string> {
  return Promise.resolve(URL.createObjectURL(file));
}
