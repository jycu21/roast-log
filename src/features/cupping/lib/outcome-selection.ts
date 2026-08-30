import {
  OUTCOME_LABEL,
  type OutcomeValue,
  type VersusPreviousValue,
} from "../../../entities/roast/outcome";

/**
 * The outcome selection's state machine, kept out of the component file so the
 * picker exports a component and nothing else (react/only-export-components).
 *
 * Two selections from one alphabetical list of eleven: a primary (required to
 * save) and an optional secondary. The design uses one chip row where chips
 * carry a "1" or "2" mark rather than two separate controls, which is why this
 * is a small machine rather than a pair of setters.
 */

export interface OutcomeSelection {
  primary: OutcomeValue | null;
  secondary: OutcomeValue | null;
  versusPrevious: VersusPreviousValue | null;
}

export const EMPTY_OUTCOME: OutcomeSelection = {
  primary: null,
  secondary: null,
  versusPrevious: null,
};

/**
 * One chip's click behaviour.
 *
 * Clicking the current primary PROMOTES the secondary into its place instead
 * of clearing both — that is what the design does, and it is what makes
 * correcting a mis-tap cheap.
 */
export function toggleOutcome(
  current: OutcomeSelection,
  clicked: OutcomeValue,
): OutcomeSelection {
  const { primary, secondary, versusPrevious } = current;
  if (primary === clicked) {
    return { primary: secondary, secondary: null, versusPrevious };
  }
  if (secondary === clicked) {
    return { primary, secondary: null, versusPrevious };
  }
  if (!primary) {
    return { primary: clicked, secondary, versusPrevious };
  }
  return { primary, secondary: clicked, versusPrevious };
}

export function outcomeHint(selection: OutcomeSelection): {
  text: string;
  toneClass: string;
} {
  const { primary, secondary } = selection;
  if (!primary) {
    return {
      text: "primary outcome required to save",
      toneClass: "text-brown",
    };
  }
  return {
    text: secondary
      ? `${OUTCOME_LABEL[primary]} · ${OUTCOME_LABEL[secondary]}`
      : `${OUTCOME_LABEL[primary]} · no secondary`,
    toneClass: "text-muted",
  };
}
