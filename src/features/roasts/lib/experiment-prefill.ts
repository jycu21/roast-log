import {
  formatSigned,
  parseRange,
  rangeMidSeconds,
} from "../../../entities/measurement";

/**
 * What quick entry holds while the operator describes a test.
 *
 * Null, not an empty draft, is OFF: the overlay's normal path must be able to
 * ask "is there an experiment?" without inspecting three empty strings.
 */
export interface ExperimentDraft {
  hypothesis: string;
  /** Chosen from real roast records. Nobody types a roast id. */
  baselineRoastId: string | null;
  intendedChange: string;
}

export const newExperimentDraft = (): ExperimentDraft => ({
  hypothesis: "",
  baselineRoastId: null,
  intendedChange: "",
});

/** Enough to save. An experiment with no hypothesis records nothing. */
export const experimentReady = (draft: ExperimentDraft): boolean =>
  draft.hypothesis.trim() !== "" &&
  draft.baselineRoastId !== null &&
  draft.intendedChange.trim() !== "";

/**
 * The difference between two plans, in the roaster's own words.
 *
 * This DERIVES NOTHING NEW. Both windows were already resolved and shown: one
 * is the plan the operator just accepted, the other is the plan the baseline
 * roast ran on. Subtracting them states a fact both records already carry —
 * "Maillard target −15 s" — so the operator confirms or rewrites a sentence
 * instead of typing arithmetic they can already see on screen.
 *
 * It is a SUGGESTION and nothing else. What the experiment is actually testing
 * is whatever the operator leaves in the box; nothing downstream reads this
 * string, and no plan value is touched by it.
 *
 * Null whenever the two are not genuinely comparable — a missing window, an
 * unparseable one, or an identical target. Guessing at a difference nobody can
 * see would be worse than leaving the field empty.
 */
export const planDifferenceSentence = (
  planned: string | null | undefined,
  baseline: string | null | undefined,
  label = "Maillard target",
): string | null => {
  const mine = midpoint(planned);
  const theirs = midpoint(baseline);
  if (mine === null || theirs === null) return null;
  const delta = Math.round(mine - theirs);
  if (delta === 0) return null;
  return `${label} ${formatSigned(delta)} s`;
};

const midpoint = (text: string | null | undefined): number | null => {
  if (!text) return null;
  const range = parseRange(text);
  if (!range) return null;
  return rangeMidSeconds(range) ?? null;
};
