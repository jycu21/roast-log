import {
  ADVISOR_DISCLAIMER,
  ADVISOR_HEADER,
  ADVISOR_RULES,
  MECHANICAL_RULE,
  type OutcomeValue,
} from "../../../entities/roast/outcome";

/**
 * The advisor — one change, from a lookup table.
 *
 * Appears on roast details once a cupping with a structured outcome has been
 * saved. It is a `Record` lookup keyed on the primary outcome and nothing more;
 * the footer says "Rules-based, not a prediction" on every card because the
 * design insists the user is never left guessing whether this is a model.
 *
 * TWO VARIANTS. A roast marked STALLED gets the mechanical card instead of a
 * taste suggestion: if the machine failed, the cup cannot be used to judge the
 * profile, so the only useful advice is to roast it properly first. Execution
 * is a human judgement (see entities/roast/execution.ts), so this branch is
 * driven by the stored flag, never re-derived from the drying miss.
 *
 * ACCEPTING IS LOAD-BEARING. It is what makes the next roast of the same lot
 * ask the Better / Same / Worse question — see `previousAcceptedRoast`.
 */

export const ADVISOR_STATES = ["PENDING", "ACCEPTED", "DISMISSED"] as const;

export type AdvisorStateValue = (typeof ADVISOR_STATES)[number];

export interface AdvisorCard {
  ruleId: string;
  header: string;
  text: string;
  /** "Rule R-07", or "Mechanical" on a stalled roast. */
  tag: string;
  /** Flag red for the mechanical variant, ink otherwise. */
  tagToneClass: string;
  /** "R-07 · Rules-based, not a prediction" */
  footer: string;
  state: AdvisorStateValue;
  /** Accept / Dismiss are only offered while the card is pending. */
  pending: boolean;
  /** Shown once settled, in place of the actions. */
  stateLabel: string | null;
  stateToneClass: string | null;
}

export interface AdvisorInput {
  primaryOutcome: OutcomeValue | null | undefined;
  stalled: boolean;
  state?: AdvisorStateValue;
}

/**
 * Build the card, or null when there is nothing to show.
 *
 * Null is the normal case for most of a roast's life: no cupping means no
 * outcome means no suggestion.
 */
export function advisorCard(input: AdvisorInput): AdvisorCard | null {
  const { primaryOutcome, stalled } = input;
  if (!primaryOutcome) return null;

  const state = input.state ?? "PENDING";
  const rule = ADVISOR_RULES[primaryOutcome];
  const ruleId = stalled ? MECHANICAL_RULE.id : rule.id;

  return {
    ruleId,
    header: stalled ? MECHANICAL_RULE.header : ADVISOR_HEADER,
    text: stalled ? MECHANICAL_RULE.text : rule.text,
    tag: stalled ? MECHANICAL_RULE.tag : `Rule ${rule.id}`,
    tagToneClass: stalled ? "text-flag" : "text-ink",
    footer: `${ruleId} · ${ADVISOR_DISCLAIMER}`,
    state,
    pending: state === "PENDING",
    stateLabel:
      state === "ACCEPTED"
        ? "Accepted · carried into the next roast of this lot"
        : state === "DISMISSED"
          ? "Dismissed"
          : null,
    stateToneClass:
      state === "ACCEPTED"
        ? "text-brown"
        : state === "DISMISSED"
          ? "text-dim"
          : null,
  };
}

/** Just enough of a roast to order it and match it to a lot. */
export interface RoastOrderFields {
  id: string;
  batch: string;
  roastDate: string;
  greenLotId: string;
  advisorState?: AdvisorStateValue | null;
}

/**
 * The most recent earlier roast of the same lot whose suggestion was accepted.
 *
 * Returns null when there is none — which is when the cupping sheet omits the
 * Better / Same / Worse question entirely. Asking it without an accepted
 * suggestion would be asking the user to compare against a change nobody made.
 *
 * Ordering is by date then batch, matching the design: batch numbers are
 * sequential per account, so the pair breaks ties within a single day.
 */
export function previousAcceptedRoast<T extends RoastOrderFields>(
  roast: RoastOrderFields,
  all: readonly T[],
): T | null {
  const key = (r: RoastOrderFields): string => `${r.roastDate}#${r.batch}`;
  const target = key(roast);

  const earlier = all
    .filter((r) => r.greenLotId === roast.greenLotId && key(r) < target)
    .sort((a, b) => (key(a) < key(b) ? 1 : -1));

  const previous = earlier[0];
  return previous?.advisorState === "ACCEPTED" ? previous : null;
}

export {
  VERSUS_PREVIOUS,
  VERSUS_PREVIOUS_LABEL,
  type VersusPreviousValue,
} from "../../../entities/roast/outcome";
