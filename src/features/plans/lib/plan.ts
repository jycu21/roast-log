import type { LotProfile, Roaster, RunSheetRow, SheetSourceKind } from "../../../shared/api/contracts";

export type PlanSourceKind = Exclude<SheetSourceKind, "PLAN">;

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

/** The word the change templates use for where a sheet came from. Null when there is nothing to compare. */
export const sourceWord = (kind: SheetSourceKind): string | null =>
  ({ PLAN: "plan", PROFILE: "profile", DEFAULT: "machine default", BLANK: null })[kind];

/** Charge °C as typed: blank is nothing set. Undefined when it is not a number. */
export const parseCharge = (text: string): number | null | undefined => {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : undefined;
};
