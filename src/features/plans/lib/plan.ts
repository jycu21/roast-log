import type { LotProfile, RoastSummary, Roaster, RunSheetRow, SheetSourceKind } from "../../../shared/api/contracts";
import { shortDay } from "../../../entities/roast-log/display";

export type PlanSourceKind = Exclude<SheetSourceKind, "PLAN" | "ROAST">;

export interface PlanSource {
  kind: PlanSourceKind;
  label: string;
  detail: string | null;
  rows: RunSheetRow[];
  chargeC: number | null;
  roastId: string | null;
}

/** What a plan for this roaster and batch size can start from, best first. */
export const planSources = (roaster: Roaster, grams: number, profiles: readonly LotProfile[]): PlanSource[] => {
  const profile = profiles.find((p) => p.roasterId === roaster.id && p.grams === grams);
  const size = roaster.sizes.find((s) => s.grams === grams);
  return [
    ...(profile
      ? [{ kind: "PROFILE" as const, label: `Lot profile · ${grams} g`, detail: `Saved from ${profile.roastNumber}`, rows: profile.rows, chargeC: profile.chargeC, roastId: profile.roastId }]
      : []),
    ...(size?.rows
      ? [{ kind: "DEFAULT" as const, label: `Machine default · ${grams} g`, detail: roaster.name, rows: size.rows, chargeC: size.chargeC, roastId: null }]
      : []),
    { kind: "BLANK", label: "Blank sheet", detail: null, rows: [], chargeC: null, roastId: null },
  ];
};

/** The size to plan when none was asked for: a saved profile's, else the roaster's largest. */
export const startingGrams = (roaster: Roaster, profiles: readonly LotProfile[]): number | null =>
  profiles.find((p) => p.roasterId === roaster.id)?.grams ?? roaster.sizes[0]?.grams ?? null;

/** An earlier roast a plan can start from; its sheet is fetched when it is picked. */
export interface RoastSource {
  roastId: string;
  number: string;
  label: string;
  detail: string;
}

/** This lot's finished roasts on this roaster, any batch size, newest first. */
export const roastSources = (roasts: readonly RoastSummary[], roasterId: string): RoastSource[] =>
  roasts
    .filter((r) => !r.draft && r.roasterId === roasterId)
    .sort((a, b) => Date.parse(b.roastedAt) - Date.parse(a.roastedAt))
    .map((r) => ({
      roastId: r.id,
      number: r.number,
      label: `${r.number} · ${shortDay(r.roastDate)}`,
      detail: [r.chargeGrams === null ? null : `${r.chargeGrams} g`, r.score === null ? "Not cupped yet" : `SCA ${r.score.toFixed(2)}`]
        .filter(Boolean).join(" · "),
    }));

/** The word the change templates use for where a sheet came from. Null when there is nothing to compare. */
export const sourceWord = (kind: SheetSourceKind, roastNumber?: string): string | null =>
  ({ PLAN: "plan", PROFILE: "profile", ROAST: roastNumber ?? "previous roast", DEFAULT: "machine default", BLANK: null })[kind];

/** Charge °C as typed: blank is nothing set. Undefined when it is not a number. */
export const parseCharge = (text: string): number | null | undefined => {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : undefined;
};
