import type { Roaster, RoasterControl, RoasterSize } from "../../../shared/api/contracts";
import type { RunSheetColumn } from "../../../entities/run-sheet/run-sheet-table";

/** "Kaleido M10" shows M10 on its card; a one-word name shows whole. */
export const cardMark = (name: string): string => name.trim().split(/\s+/).at(-1) ?? name;

export const cardInitial = (name: string): string => name.trim().charAt(0).toUpperCase();

/** HEAT · AIR · DRUM */
export const controlLine = (controls: readonly RoasterControl[]): string =>
  controls.map((c) => c.name.toUpperCase()).join(" · ");

export const sheetCount = (roaster: Roaster): number => roaster.sizes.filter((s) => s.rows !== null).length;

/** Template: Charge {temp} °C · {n} steps, or No sheet yet. */
export const sizeLine = (size: RoasterSize): string =>
  size.rows === null ? "No sheet yet" : `Charge ${size.chargeC ?? "—"} °C · ${size.rows.length} steps`;

/** The closest other size that has a sheet; the larger one wins a tie. */
export const nearestSheetSize = (sizes: readonly RoasterSize[], grams: number): RoasterSize | null =>
  sizes
    .filter((s) => s.grams !== grams && s.rows !== null)
    .sort((a, b) => Math.abs(a.grams - grams) - Math.abs(b.grams - grams) || b.grams - a.grams)[0] ?? null;

export const columnsOf = (controls: readonly RoasterControl[]): RunSheetColumn[] =>
  controls.map((c) => ({ id: c.id, label: c.name, unit: c.unit }));

/** Template errors: Enter a batch weight in grams. / {g} g already exists. */
export const checkNewSize = (
  text: string,
  sizes: readonly RoasterSize[],
): { ok: true; grams: number } | { ok: false; message: string } => {
  const grams = Number(text.trim());
  if (!Number.isInteger(grams) || grams < 100) return { ok: false, message: "Enter a batch weight in grams." };
  if (sizes.some((s) => s.grams === grams)) return { ok: false, message: `${grams} g already exists.` };
  return { ok: true, grams };
};
