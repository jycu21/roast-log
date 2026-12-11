import { describe, expect, it } from "vitest";
import { photoTakenAt } from "./photo";

/** A JPEG with one EXIF segment: IFD0 → Exif IFD → the date tag. */
const jpeg = ({ little, tag, date }: { little: boolean; tag: number; date: string }): ArrayBuffer => {
  const text = new TextEncoder().encode(`${date}\0`);
  const tiff = new DataView(new ArrayBuffer(8 + 18 + 18 + text.length));
  const u16 = (at: number, v: number) => tiff.setUint16(at, v, little);
  const u32 = (at: number, v: number) => tiff.setUint32(at, v, little);
  u16(0, little ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8);
  const entry = (at: number, id: number, type: number, count: number, value: number) => {
    u16(at, id); u16(at + 2, type); u32(at + 4, count); u32(at + 8, value);
  };
  const viaExif = tag === 0x9003;
  u16(8, 1);
  entry(10, viaExif ? 0x8769 : tag, viaExif ? 4 : 2, viaExif ? 1 : text.length, viaExif ? 26 : 44);
  u32(22, 0);
  u16(26, 1);
  entry(28, tag, 2, text.length, 44);
  u32(40, 0);
  new Uint8Array(tiff.buffer).set(text, 44);

  const app1 = new Uint8Array(10 + tiff.byteLength);
  const head = new DataView(app1.buffer);
  head.setUint16(0, 0xffe1); head.setUint16(2, app1.length - 2); head.setUint32(4, 0x45786966); head.setUint16(8, 0);
  app1.set(new Uint8Array(tiff.buffer), 10);
  const file = new Uint8Array(2 + app1.length + 2);
  file.set([0xff, 0xd8]); file.set(app1, 2); file.set([0xff, 0xd9], 2 + app1.length);
  return file.buffer;
};

describe("photoTakenAt", () => {
  it("reads DateTimeOriginal from the Exif IFD as local time", () => {
    expect(photoTakenAt(jpeg({ little: false, tag: 0x9003, date: "2026:12:12 10:14:03" })))
      .toEqual(new Date(2026, 11, 12, 10, 14, 3));
  });

  it("falls back to DateTime, in either byte order", () => {
    expect(photoTakenAt(jpeg({ little: true, tag: 0x0132, date: "2026:12:11 08:05:00" })))
      .toEqual(new Date(2026, 11, 11, 8, 5, 0));
  });

  it("gives nothing for a file that is not a JPEG or has no usable date", () => {
    expect(photoTakenAt(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toBeNull();
    expect(photoTakenAt(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer)).toBeNull();
    expect(photoTakenAt(jpeg({ little: false, tag: 0x9003, date: "0000:00:00 00:00:00" }))).toBeNull();
  });
});
