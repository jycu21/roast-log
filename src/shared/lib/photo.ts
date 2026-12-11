/**
 * Reading and preparing photos of the roaster screen before they upload.
 * Plain byte reading only: nothing here looks at what the photo shows.
 */

const DATE_TIME = 0x0132;
const EXIF_IFD = 0x8769;
const DATE_TIME_ORIGINAL = 0x9003;

/** "2026:12:12 10:14:03" as the device's local time. */
const parseExifDate = (text: string): Date | null => {
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!match) return null;
  const [y, mo, d, h, mi, s] = match.slice(1).map(Number) as [number, number, number, number, number, number];
  const at = new Date(y, mo - 1, d, h, mi, s);
  return Number.isNaN(at.getTime()) || y < 1990 ? null : at;
};

/**
 * When a JPEG was taken, from its EXIF DateTimeOriginal (or DateTime). Null
 * when the file is not a JPEG or carries no date.
 */
export const photoTakenAt = (bytes: ArrayBuffer): Date | null => {
  const view = new DataView(bytes);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
    const length = view.getUint16(offset + 2);
    if (marker === 0xffe1 && offset + 10 <= view.byteLength && view.getUint32(offset + 4) === 0x45786966) {
      return readTiff(view, offset + 10, offset + 2 + length);
    }
    offset += 2 + length;
  }
  return null;
};

const readTiff = (view: DataView, start: number, end: number): Date | null => {
  if (start + 8 > end) return null;
  const little = view.getUint16(start) === 0x4949;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);

  const entries = (ifd: number): Map<number, number> => {
    const tags = new Map<number, number>();
    const at = start + ifd;
    if (at + 2 > end) return tags;
    const count = u16(at);
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      if (entry + 12 > end) break;
      tags.set(u16(entry), entry);
    }
    return tags;
  };

  const ascii = (entry: number): string | null => {
    const count = u32(entry + 4);
    const at = count <= 4 ? entry + 8 : start + u32(entry + 8);
    if (at + count > end) return null;
    let text = "";
    for (let i = 0; i < count; i++) {
      const code = view.getUint8(at + i);
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
    return text;
  };

  const root = entries(u32(start + 4));
  const exifPointer = root.get(EXIF_IFD);
  const exif = exifPointer === undefined ? new Map<number, number>() : entries(u32(exifPointer + 8));
  for (const entry of [exif.get(DATE_TIME_ORIGINAL), root.get(DATE_TIME)]) {
    if (entry === undefined) continue;
    const text = ascii(entry);
    const at = text === null ? null : parseExifDate(text);
    if (at !== null) return at;
  }
  return null;
};

const isHeic = (file: File) => /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

/**
 * An iPhone HEIC becomes a JPEG before it uploads, so every browser can show
 * it. Where the browser cannot decode HEIC, the file goes up as it is.
 */
export const uploadable = async (file: File): Promise<File> => {
  if (!isHeic(file) || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    return blob === null ? file : new File([blob], file.name.replace(/\.hei[cf]$/i, ".jpg"), { type: "image/jpeg" });
  } catch {
    return file;
  }
};
