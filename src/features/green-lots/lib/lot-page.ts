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

/**
 * The profiles saved from this lot's own roasts, largest batch first. A batch size only shows once
 * a roast of it has been saved; the roaster's setup never makes a tile on its own.
 */
export const savedProfiles = (profiles: readonly LotProfile[]): LotProfile[] =>
  [...profiles].sort((a, b) => a.roasterId.localeCompare(b.roasterId) || b.grams - a.grams);

/** The time of the step marked Drop (or on an older sheet, named Drop), as the plan writes it. */
export const dropTime = (rows: readonly RunSheetRow[]): string | null => {
  const drop = rows.find((row) => milestoneOf(row) === "DROP");
  return drop ? formatSheetTime(drop.time) : null;
};

/** Charge BT 214 °C · target drop FC+1:20, leaving out what the plan does not set. */
export const plannedLine = (plan: Pick<Plan, "chargeC" | "rows">): string =>
  [plan.chargeC === null ? null : `Charge BT ${plan.chargeC} °C`, dropTime(plan.rows) === null ? null : `target drop ${dropTime(plan.rows)}`]
    .filter((part): part is string => part !== null)
    .join(" · ");

const SOURCE: Record<Plan["sourceKind"], string> = {
  PROFILE: "FROM SAVED PROFILE",
  ROAST: "FROM AN EARLIER ROAST",
  DEFAULT: "FROM ROASTER DEFAULT FOR THIS SIZE",
  BLANK: "FROM BLANK SHEET",
};

/** 1000 G · FROM SAVED PROFILE, or FROM R-004 when the plan starts from a roast that is still there. */
export const planSourceLine = (plan: Pick<Plan, "grams" | "sourceKind">, roastNumber?: string): string =>
  `${plan.grams} G · ${plan.sourceKind === "ROAST" && roastNumber !== undefined ? `FROM ${roastNumber}` : SOURCE[plan.sourceKind]}`;
