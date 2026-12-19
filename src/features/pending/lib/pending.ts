import { GramsSchema, type Lot, type Plan, type RoastSummary } from "../../../shared/api/contracts";
import { shortDay } from "../../../entities/roast-log/display";
import { localDay } from "../../../shared/lib/local-day";

/** Only ambiguous choices need an ID, including plans from different years. */
export function planOptions(plans: readonly Plan[]) {
  const counts = new Map<string, number>();
  const labels = plans.map(p => {
    const label = [p.sheet?.objective?.label, `${p.grams} g`, shortDay(p.plannedFor ?? p.updatedAt),
      `v${p.revision ?? 0}`, p.sheet?.experimental && "Test"].filter(Boolean).join(" · ");
    counts.set(label, (counts.get(label) ?? 0) + 1);
    return label;
  });
  return plans.map(({ id, grams }, i) => {
    const label = labels[i]!;
    return { id, grams, label: counts.get(label) === 1 ? label : label + " · " + id.slice(-6) };
  });
}

/** A lot offered by quick record, with the open plan the save would lock. */
export interface QuickLot {
  lot: Lot;
  plan: Plan | null;
}

/**
 * Lots to record from, best guess first: the lot with an open plan on this
 * roaster, then the most recently roasted. A lot whose stock is tracked and
 * used up is left out. An untracked lot is always offered.
 */
export const quickLots = (
  lots: readonly Lot[],
  plans: readonly Plan[],
  roasts: readonly Pick<RoastSummary, "lotId" | "roastedAt">[],
  roasterId: string,
): QuickLot[] => {
  const last = new Map<string, string>();
  for (const roast of roasts)
    if ((last.get(roast.lotId) ?? "") < roast.roastedAt) last.set(roast.lotId, roast.roastedAt);
  return lots
    .filter((lot) => lot.stockGrams === null || lot.stockGrams > 0)
    .map((lot) => ({ lot, plan: plans.find((p) => p.lotId === lot.id && p.roasterId === roasterId && p.roastId === null) ?? null }))
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) =>
      Number(b.entry.plan !== null) - Number(a.entry.plan !== null)
      || (last.get(b.entry.lot.id) ?? "").localeCompare(last.get(a.entry.lot.id) ?? "")
      || a.index - b.index)
    .map(({ entry }) => entry);
};

/** A batch size chip fills the green weight; the plan's size is picked first. */
export const startingGrams = (sizes: readonly number[], plan: Plan | null): number | null =>
  plan !== null ? plan.grams : sizes.length === 0 ? null : Math.max(...sizes);

/** 12 Dec · 3 roasts pending */
export const pendingLine = (roasts: readonly Pick<RoastSummary, "draft" | "roastedGrams" | "weightNotTaken">[], day: string | null): string => {
  const need = roasts.filter((r) => batchState(r) === "NEEDS_WEIGHT").length;
  return [day === null ? null : shortDay(day), `${roasts.length} ${roasts.length === 1 ? "roast" : "roasts"}`,
    `${need === 0 ? "none need" : need === 1 ? "1 needs" : `${need} need`} roasted weight`].filter(Boolean).join(" · ");
};

/** What a pending roast still lacks, in the order it gets filled in. */
export const stillToDo = (roast: Pick<RoastSummary, "draft" | "roastedGrams" | "weightNotTaken" | "firstCrackSeconds" | "dropSeconds" | "colour">): string[] => [
  ...(batchState(roast) === "NEEDS_WEIGHT" ? ["roasted weight"] : []),
  ...(roast.firstCrackSeconds === null || roast.dropSeconds === null ? ["times from the photo"] : []),
  ...(roast.colour.bean === null && roast.colour.ground === null ? ["Agtron"] : []),
];

/** Drafts by roast day, newest day first and newest roast first within it. */
export const byDay = <T extends Pick<RoastSummary, "roastDate" | "roastedAt">>(roasts: readonly T[]): { day: string; roasts: T[] }[] => {
  const days = new Map<string, T[]>();
  for (const roast of [...roasts].sort((a, b) => b.roastedAt.localeCompare(a.roastedAt)))
    days.set(roast.roastDate, [...(days.get(roast.roastDate) ?? []), roast]);
  return [...days.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([day, list]) => ({ day, roasts: list }));
};

/** The order Finish details goes through the drafts: the first roasted first. */
export const finishOrder = <T extends Pick<RoastSummary, "roastedAt">>(roasts: readonly T[]): T[] =>
  [...roasts].sort((a, b) => a.roastedAt.localeCompare(b.roastedAt));

const ORDINAL = ["th", "st", "nd", "rd"];

/** 4th roast today */
export const nthToday = (n: number): string => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ORDINAL[n % 10] ?? "th";
  return `${n}${suffix} roast today`;
};

/** 10:14, on this device's clock. */
export const localTime = (iso: string): string => {
  const at = new Date(iso);
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
};

/** An ISO time with this device's offset, so the day it falls on is the roaster's day. */
export const localIso = (at: Date): string => {
  const offset = -at.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const hh = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
  const mm = String(Math.abs(offset) % 60).padStart(2, "0");
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}:${String(at.getSeconds()).padStart(2, "0")}`;
  return `${localDay(at)}T${time}${sign}${hh}:${mm}`;
};

/** The number the next roast will get: drafts count, so two quick records never share one. */
export const nextRoastNumber = (roasts: readonly Pick<RoastSummary, "number">[]): string => {
  const highest = Math.max(0, ...roasts.map((r) => Number(r.number.replace(/^R-/, "")) || 0));
  return `R-${String(highest + 1).padStart(3, "0")}`;
};

/** A green weight as typed, or null when it is not one. */
export const parseGrams = (text: string): number | null => {
  const value = Number(text.trim());
  return text.trim() !== "" && GramsSchema.safeParse(value).success ? value : null;
};

/** Where a batch is: waiting for its roasted weight, for its details, or done. */
export type BatchState = "NEEDS_WEIGHT" | "NEEDS_DETAILS" | "FINISHED";
export const batchState = (roast: Pick<RoastSummary, "draft" | "roastedGrams" | "weightNotTaken">): BatchState =>
  !roast.draft ? "FINISHED" : roast.roastedGrams === null && roast.weightNotTaken !== true ? "NEEDS_WEIGHT" : "NEEDS_DETAILS";
