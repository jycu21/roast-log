/**
 * Cupping outcomes and the advisor's rule table.
 *
 * Eleven outcomes, held in ALPHABETICAL order by label because that is the
 * order the picker renders them in (§7 of the design's conventions: tasting
 * notes, processes and lot suggestions are all alphabetical). The enum order
 * here IS the display order — do not re-sort at the component.
 *
 * The rule table is a lookup, not a model. Every advisor card says so in its
 * footer, and that wording is part of the design rather than a disclaimer we
 * added.
 */

export const OUTCOMES = [
  "ASHY",
  "BAKED",
  "BITTER_FINISH",
  "FLAT",
  "GRASSY",
  "HARSH_ACIDITY",
  "MUTED_SWEETNESS",
  "ROASTY",
  "SWEET_AND_CLEAR",
  "THIN_BODY",
  "UNDERDEVELOPED",
] as const;

export type OutcomeValue = (typeof OUTCOMES)[number];

export const OUTCOME_LABEL: Record<OutcomeValue, string> = {
  ASHY: "Ashy",
  BAKED: "Baked",
  BITTER_FINISH: "Bitter finish",
  FLAT: "Flat",
  GRASSY: "Grassy",
  HARSH_ACIDITY: "Harsh acidity",
  MUTED_SWEETNESS: "Muted sweetness",
  ROASTY: "Roasty",
  SWEET_AND_CLEAR: "Sweet & clear",
  THIN_BODY: "Thin body",
  UNDERDEVELOPED: "Underdeveloped",
};

/**
 * Which end of DEVELOPMENT an outcome points at.
 *
 * The single semantic source for this classification. The advisor renders the
 * rule text; the observed-evidence statistics read this field. Two modules
 * separately deciding that "Grassy" means underdeveloped is how they end up
 * disagreeing after someone edits one of them.
 *
 * OTHER is not neutral evidence — it is EXCLUDED. If our own rule says the fix
 * is a charge or Maillard change, that roast says nothing about where the
 * development window should sit, and folding it in as a middling data point
 * would drag the range toward whatever it happened to measure.
 */
export type DevelopmentDirection = "UNDER" | "OVER" | "OTHER";

export interface AdvisorRule {
  id: string;
  /** One sentence, one change. Rendered verbatim. */
  text: string;
  /** Derived from what the rule actually does, not from the outcome's name. */
  development: DevelopmentDirection;
}

export const ADVISOR_RULES: Record<OutcomeValue, AdvisorRule> = {
  ASHY: {
    id: "R-07",
    text: "Drop 3°C earlier — the finish is picking up scorch, not roast.",
    development: "OVER",
  },
  BAKED: {
    id: "R-02",
    text: "Raise charge 2°C next roast — the front half is starving.",
    development: "OTHER",
  },
  BITTER_FINISH: {
    id: "R-09",
    text: "Shorten development by 10 s and leave the drop temperature alone.",
    development: "OVER",
  },
  FLAT: {
    id: "R-11",
    text: "Hold charge and stretch Maillard by 15 s — sweetness is arriving too late.",
    development: "OTHER",
  },
  GRASSY: {
    id: "R-01",
    text: "Extend development by 15 s; the bean is leaving the drum under-cooked.",
    development: "UNDER",
  },
  HARSH_ACIDITY: {
    id: "R-05",
    text: "Add 12 s to Maillard.",
    development: "OTHER",
  },
  MUTED_SWEETNESS: {
    id: "R-04",
    text: "Hold full heat 15 s longer early — bring the dry end forward with energy, not the clock.",
    development: "OTHER",
  },
  ROASTY: { id: "R-08", text: "Drop 2°C earlier.", development: "OVER" },
  SWEET_AND_CLEAR: {
    id: "R-00",
    text: "Repeat this roast unchanged and log it as the reference roast for this lot.",
    development: "OTHER",
  },
  THIN_BODY: {
    id: "R-06",
    text: "Add 10 s of development.",
    development: "UNDER",
  },
  UNDERDEVELOPED: {
    id: "R-03",
    text: "Push development 20 s longer, keeping first crack in the same window.",
    development: "UNDER",
  },
};

/**
 * The stalled-roast variant. Replaces the taste suggestion entirely: if the
 * machine failed, the cup cannot be used to judge the profile, so the only
 * useful advice is to roast it properly first.
 */
export const MECHANICAL_RULE = {
  id: "R-M1",
  header: "Next roast — fix the mechanics",
  text: "Momentum lost during the roast — repeat this plan inside the corridor before changing anything for taste.",
  tag: "Mechanical",
} as const;

export const ADVISOR_HEADER = "Next roast — one change";
export const ADVISOR_DISCLAIMER = "Rules-based, not a prediction";

/**
 * THERE IS NO RULE HERE THAT APPROVES A ROAST.
 *
 * `approvesOnSave` used to live at this line: "Sweet & clear" approved the
 * batch, anything else rejected it. It is gone deliberately. What a cup tasted
 * of and whether the roast is worth repeating are different claims, and the
 * second decides what every future plan of that coffee is copied from — so the
 * operator states it, on the sheet, and `POST /api/roasts/:id/cupping` carries
 * it only when they did.
 */

/**
 * How this roast compared with the previous one of the same lot.
 *
 * Lives here rather than beside the advisor because two features render it —
 * the cupping sheet asks the question, roast details shows the answer — and
 * features may never import each other (§2).
 */
export const VERSUS_PREVIOUS = ["BETTER", "SAME", "WORSE"] as const;

export type VersusPreviousValue = (typeof VERSUS_PREVIOUS)[number];

export const VERSUS_PREVIOUS_LABEL: Record<VersusPreviousValue, string> = {
  BETTER: "Better",
  SAME: "Same",
  WORSE: "Worse",
};
