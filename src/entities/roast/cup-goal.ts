/**
 * Cup goal — what the roast is being aimed at.
 *
 * Sets the Maillard, development and ΔBT halves of a roast plan. Heat
 * tolerance sets charge and drying; see entities/green-lot/heat-tolerance.ts
 * for why the two are independent.
 *
 * ΔBT here is a plain temperature difference in °C (drop bead temp − first
 * crack bead temp), NOT a per-minute rate. The project context document
 * describes it as a rate; the design markup does not, and the markup wins.
 *
 * THESE NUMBERS ARE A HEURISTIC, NOT A SOURCE. Every range below is an authored
 * constant from the design canvas. There is no citation anywhere in the design,
 * the spec or this repo, they are not an average of anything, and they are not
 * attributable to Rao or any other published method — the seeded roasts' own
 * ΔBT runs 4–7°C, which the table brackets almost exactly, so they read as
 * numbers written to fit the demo data.
 *
 * The direction is defensible roasting logic (less rise → more clarity, more
 * rise → more body for milk). The absolute °C value is not portable: a bead
 * probe reads differently by placement, batch mass and thermal lag, so a band
 * that is right on one M10 at 600 g means little elsewhere.
 *
 * They are therefore presented as a STARTING ESTIMATE and nothing else. What a
 * roaster's own log actually says lives in
 * features/roasts/lib/observed-evidence.ts, is shown beside these values, and
 * is only ever applied by an explicit action.
 */

export const CUP_GOALS = [
  "CLARITY",
  "FRUITY_BLACK",
  "OMNI",
  "BODY_BLACK",
  "MILK",
] as const;

export type CupGoalValue = (typeof CUP_GOALS)[number];

export interface CupGoalMeta {
  label: string;
  maillardRange: readonly [string, string];
  developmentRange: readonly [string, string];
  /** Expected ΔBT in whole °C, as authored. */
  deltaBtRange: readonly [string, string];
}

export const CUP_GOAL_META: Record<CupGoalValue, CupGoalMeta> = {
  CLARITY: {
    label: "Clarity",
    maillardRange: ["2:45", "3:05"],
    developmentRange: ["1:05", "1:15"],
    deltaBtRange: ["4", "5"],
  },
  FRUITY_BLACK: {
    label: "Fruity black",
    maillardRange: ["3:00", "3:15"],
    developmentRange: ["1:10", "1:25"],
    deltaBtRange: ["5", "6"],
  },
  OMNI: {
    label: "Omni",
    maillardRange: ["3:05", "3:25"],
    developmentRange: ["1:15", "1:30"],
    deltaBtRange: ["6", "7"],
  },
  BODY_BLACK: {
    label: "Body black",
    maillardRange: ["3:15", "3:30"],
    developmentRange: ["1:15", "1:30"],
    deltaBtRange: ["6", "7"],
  },
  MILK: {
    label: "Milk",
    maillardRange: ["3:20", "3:40"],
    developmentRange: ["1:25", "1:35"],
    deltaBtRange: ["7", "8"],
  },
};

/** The goal a fresh plan draft opens on. */
export const DEFAULT_CUP_GOAL: CupGoalValue = "OMNI";
