import type { Lot, LotProfile, Plan, RunSheetRow } from "../../../shared/api/contracts";
import { milestoneOf, formatSheetTime } from "../../../entities/run-sheet/run-sheet";

/** Rwanda Inzovu Peaberry · Washed · 2025/26 crop */
export const lotLine = (lot: Pick<Lot, "name" | "process" | "cropYear">): string =>
  [lot.name, lot.process, lot.cropYear === null ? null : `${lot.cropYear} crop`]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");

/** 1700–1900 m, or one end when only one is known. Null when neither is. */
export const altitudeText = (min: number | null, max: number | null): string | null => {
  if (min === null && max === null) return null;
  if (min === null || max === null || min === max) return `${min ?? max} m`;
  return `${min}–${max} m`;
};

export interface ProfileTile {
  grams: number;
  profile: LotProfile | null;
}

/** One tile per batch size the roaster has, and per size with a profile, largest first. */
export const profileTiles = (sizes: readonly number[], profiles: readonly LotProfile[]): ProfileTile[] =>
  [...new Set([...sizes, ...profiles.map((p) => p.grams)])]
    .sort((a, b) => b - a)
    .map((grams) => ({ grams, profile: profiles.find((p) => p.grams === grams) ?? null }));

/** The time of the step marked Drop (or on an older sheet, named Drop), as the plan writes it. */
export const dropTime = (rows: readonly RunSheetRow[]): string | null => {
  const drop = rows.find((row) => milestoneOf(row) === "DROP");
  return drop ? formatSheetTime(drop.time) : null;
};

/** Charge 214 °C · target drop FC+1:20, leaving out what the plan does not set. */
export const plannedLine = (plan: Pick<Plan, "chargeC" | "rows">): string =>
  [plan.chargeC === null ? null : `Charge ${plan.chargeC} °C`, dropTime(plan.rows) === null ? null : `target drop ${dropTime(plan.rows)}`]
    .filter((part): part is string => part !== null)
    .join(" · ");

const SOURCE: Record<Plan["sourceKind"], string> = {
  PROFILE: "FROM SAVED PROFILE",
  ROAST: "FROM AN EARLIER ROAST",
  DEFAULT: "FROM MACHINE DEFAULT",
  BLANK: "FROM BLANK SHEET",
};

/** 1000 G · FROM SAVED PROFILE, or FROM R-004 when the plan starts from a roast that is still there. */
export const planSourceLine = (plan: Pick<Plan, "grams" | "sourceKind">, roastNumber?: string): string =>
  `${plan.grams} G · ${plan.sourceKind === "ROAST" && roastNumber !== undefined ? `FROM ${roastNumber}` : SOURCE[plan.sourceKind]}`;
