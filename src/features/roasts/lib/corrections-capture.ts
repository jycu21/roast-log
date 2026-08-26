import type { Machine } from "../../../entities/roast/machine";
import type { RoastCorrection } from "../../../entities/roast/control-sequence";

/**
 * What the roaster answered about deviations, before it becomes a stored value.
 *
 * THREE STATES, all distinct:
 *   null   — not recorded. Nobody was asked, or the roast predates the field.
 *   []     — the roaster confirmed the roast followed its plan.
 *   [...]  — recorded deviations.
 *
 * The middle one is a POSITIVE FACT and is what makes a reference roast
 * copyable. Defaulting to it would file every historical roast as textbook and
 * then feed those invented clean runs into the evidence that promotes machine
 * defaults.
 */
export interface CorrectionAnswer {
  /** Whether the roaster was put in front of the question at all. */
  asked: boolean;
  /** Their answer. Null while unanswered. */
  deviated: boolean | null;
  entries: readonly RoastCorrection[];
}

export const correctionsFromAnswer = (
  answer: CorrectionAnswer,
): RoastCorrection[] | null => {
  if (!answer.asked || answer.deviated == null) return null;
  if (answer.deviated === false) return [];
  // "Yes, deviations happened" with nothing listed is an UNFINISHED answer, not
  // a confirmation that none happened. Storing [] here would record the
  // opposite of what the roaster said.
  return answer.entries.length > 0 ? [...answer.entries] : null;
};

export const describeCorrections = (
  corrections: readonly RoastCorrection[] | null,
): string =>
  corrections == null
    ? "Changes during the roast were not recorded."
    : corrections.length === 0
      ? "This roast followed its plan."
      : `${corrections.length} change${corrections.length === 1 ? "" : "s"} during the roast.`;

/**
 * The channels a correction may name — this machine's, in run-sheet order.
 *
 * Not a fixed heat/air/drum list. A fluid bed has no drum to offer, and a
 * hybrid has two energy channels that must both be offerable by name.
 */
export const channelOptionsFor = (
  machine: Pick<Machine, "controlChannels">,
): { channelId: string; label: string }[] =>
  [...machine.controlChannels]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((c) => ({ channelId: c.id, label: c.label }));
