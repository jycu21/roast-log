import type { ResolvePlanResponse } from "../../../shared/api/contracts";

/**
 * What this plan is built on, in one line the operator can read at a glance.
 *
 * The server decides the basis; this only names it. Two rules govern the
 * wording:
 *
 * 1. NO INTERNAL VOCABULARY REACHES THE SCREEN. `SEVERAL_APPROVED_CHOOSE_ONE`,
 *    `GREEN_RULE_WITH_HISTORY` and branch numbers are how the engine talks to
 *    itself. An operator standing at a machine needs "based on Roast 14".
 *
 * 2. THE HEADLINE IS A CATEGORY, THE DETAIL IS THE FACT. "SAME LOT" tells you
 *    which kind of plan this is; "Based on Roast 14" tells you which roast. The
 *    two together answer "what am I about to do, and why" without opening
 *    anything.
 */

export type PlanBasisKind =
  | "NEW_COFFEE"
  | "SAME_LOT"
  | "DEVELOPMENT"
  | "REFERENCE"
  | "BORROWED_START"
  | "NEEDS_CHOICE"
  | "UNAVAILABLE";

export interface PlanBasis {
  kind: PlanBasisKind;
  /** The category, in caps, e.g. "SAME LOT". */
  headline: string;
  /** The specific fact, e.g. "Based on Roast 14". */
  detail: string;
}

const batchOf = (resolution: ResolvePlanResponse): string | null =>
  resolution.sameLotPlanBasis?.sourceBatch ?? null;

export const planBasis = (
  resolution: ResolvePlanResponse | null,
): PlanBasis | null => {
  if (!resolution) return null;

  if (resolution.status === "PLANNING_UNAVAILABLE")
    return {
      kind: "UNAVAILABLE",
      headline: "Unavailable",
      detail:
        resolution.planningUnavailableBecause ??
        "No plan can be generated for this profile.",
    };

  if (resolution.status === "NEEDS_USER_CHOICE")
    return {
      kind: "NEEDS_CHOICE",
      headline: "Needs choice",
      detail: "Choose a prior roast to build on, or start fresh.",
    };

  const batch = batchOf(resolution);

  switch (resolution.basis.kind) {
    /**
     * The exact-coffee, same-profile reference: the roast this coffee is known
     * to be good at, resolved from the record.
     *
     * It says REFERENCE and names the roast. It must never read "chosen
     * manually" — that phrase belongs to the separate cross-lot borrowing
     * workflow below, where a person genuinely picked another coffee's roast as
     * a hypothesis. Collapsing the two would make an established basis and a
     * guess indistinguishable months later.
     */
    case "COPIED_FROM_REFERENCE":
      return {
        kind: "REFERENCE",
        headline: "Reference",
        detail: batch
          ? `Starting from Roast ${batch}`
          : "Starting from the reference roast",
      };

    // A change was accepted after the last roast, so this one is deliberately
    // different from what came before it.
    case "COPIED_FROM_LAST_WITH_ACCEPTED_CHANGE":
      return {
        kind: "DEVELOPMENT",
        headline: "Development",
        detail: batch
          ? `Roast ${batch} + planned change`
          : "Building on the last roast, with a change",
      };

    /**
     * A roast of ANOTHER coffee, borrowed on purpose.
     *
     * "Borrowed" rather than "Same lot", because it is not this lot's history
     * and the headline is the only thing some operators will read.
     *
     * THE HEADLINE IS DELIBERATELY NOT "STARTING GUESS". Those same two words
     * already head the banner two lines above, which fires when the batch
     * PROFILE has never been validated — a different doubt about a different
     * thing, and both banners appear together on a new coffee. The phrase still
     * belongs in this line, so it sits in the detail where it has a subject:
     * "Starting guess FROM Roast 14".
     *
     * The detail also names the coffee and says who chose it. What it does NOT
     * say is that the two coffees, or their processes, are alike — nobody
     * established that, and the panel underneath spells out that nobody did.
     */
    case "MANUAL_STARTING_POINT": {
      const chosen = resolution.startingPoint?.chosen;
      return {
        kind: "BORROWED_START",
        headline: "Borrowed",
        detail: chosen
          ? `Starting guess from Roast ${chosen.sourceBatch} · ${chosen.sourceLotName} · chosen manually`
          : "Starting guess from a previous roast · chosen manually",
      };
    }

    case "COPIED_FROM_ONLY_APPROVED":
    case "COPIED_FROM_USER_CHOICE":
      return {
        kind: "SAME_LOT",
        headline: "Same lot",
        detail: batch ? `Based on Roast ${batch}` : "Based on a previous roast",
      };

    case "SEVERAL_APPROVED_CHOOSE_ONE":
    case "SAME_LOT_NOTHING_SUITABLE":
      return {
        kind: "NEEDS_CHOICE",
        headline: "Needs choice",
        detail: "Choose a prior roast to build on, or start fresh.",
      };

    case "NO_HEURISTIC_CONFIGURED":
      return {
        kind: "UNAVAILABLE",
        headline: "Unavailable",
        detail: "No plan can be generated for this profile.",
      };

    // No usable same-lot history. The plan comes from the profile's own numbers
    // and whatever other coffees had to say — this coffee is new here.
    case "GREEN_RULE_ONLY":
    case "GREEN_RULE_WITH_HISTORY":
      return {
        kind: "NEW_COFFEE",
        headline: "New coffee",
        detail: "Starting plan from this batch profile",
      };
  }
};

/**
 * Whether the plan rests broadly on unvalidated numbers.
 *
 * ONE BANNER, NOT A BADGE PER ROW. Every derived value on an uncalibrated
 * profile inherits `STARTING_GUESS`, so stamping each one put the same four
 * words on screen a dozen times and turned a real caveat into wallpaper.
 */
export const isStartingGuess = (
  resolution: ResolvePlanResponse | null,
): boolean => {
  const plan = resolution?.resolvedPlan;
  if (!plan) return false;
  const targets = plan.resolvedTargets.sources;
  return (
    plan.resolvedChargeSource === "STARTING_GUESS" ||
    Object.values(targets).some((source) => source === "STARTING_GUESS")
  );
};
