import {
  technicalEligibilityFor,
  type EvidenceEligibility,
} from "../../../entities/roast/evidence-eligibility";
import {
  sourceEligibilityForNumericBasis,
  type SourceClassification,
} from "../../../entities/roast/source-classification";
import type { TechnicalRoastAssessment } from "../../../entities/roast/technical-assessment";
import { copyUsability, type SameLotRoast } from "./first-roast-selection";

/**
 * MANUALLY CHOOSING A PREVIOUS ROAST AS A STARTING GUESS.
 *
 * The one thing this file exists to make possible is a human sentence: "I have
 * never roasted a Red Honey, but I have roasted Honeys, and I want to start
 * from that one." The software's job is to let the operator say it, record that
 * THEY said it, and never say it on their behalf.
 *
 * WHAT THIS FILE DELIBERATELY DOES NOT DO
 *
 *   It does not know that Red Honey and Honey are related. It has no process
 *   family, no substring match, no fuzzy classifier, no equivalence table. The
 *   exact label the Green Lot owns is carried through verbatim and shown; what
 *   it means is the operator's judgement, not the app's.
 *
 *   It does not score. There is no "87% similar" and no "most similar coffee",
 *   because neither has a definition this codebase could defend. Ordering is a
 *   fixed sequence of separately-stateable facts (see `compareCandidates`), and
 *   every reason a candidate carries is a quantity or a flag the operator can
 *   check.
 *
 *   It does not relax the numeric-evidence boundary. A deliberate human choice
 *   is permission to BORROW, never permission to convert 600 g numbers into
 *   1000 g numbers. `machineBatchProfileId` equality is checked here, again in
 *   the planning operation, and a third time by the resolver, and no branch
 *   anywhere accepts "but the user picked it" as an answer.
 */

/** The exact process label, or null when the lot has none recorded. */
export const processLabel = (process: string | null): string | null => {
  const trimmed = (process ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * IDENTITY OF THE LABEL, NOT SIMILARITY OF MEANING.
 *
 * Case and surrounding whitespace are the same label typed differently; "Red
 * Honey" and "Honey" are two labels, and this returns false for them. That
 * distinction is the entire safety property: the app may say "you have not
 * roasted Red Honey before" because it can check that exactly, and it may never
 * say "Honey is close enough" because nothing here can check that at all.
 */
export const sameProcessLabel = (a: string | null, b: string | null): boolean => {
  const left = processLabel(a);
  const right = processLabel(b);
  return left != null && right != null && left.toLowerCase() === right.toLowerCase();
};

/**
 * What the app actually knows about this coffee's history, stated precisely.
 *
 * Each flag answers one checkable question. The UI composes them into a
 * sentence; it must never widen one into another, because "you have never
 * roasted this process" and "this process has no history on this batch profile"
 * are different facts and only one of them is usually true.
 */
export interface StartingPointHistory {
  /** Verbatim from the Green Lot. Never normalised into a family. */
  processLabel: string | null;
  /** Any roast, any profile, whose lot carries this exact label. */
  processRoastedBefore: boolean;
  /** The same question, narrowed to the profile being planned. */
  processRoastedOnThisProfile: boolean;
  lotRoastedBefore: boolean;
  lotRoastedOnThisProfile: boolean;
}

export type StartingPointFact =
  | { kind: "REFERENCE_ROAST" }
  | { kind: "APPROVED" }
  | { kind: "SAME_EXACT_PROCESS" }
  | { kind: "DENSITY_DIFFERENCE"; deltaGramsPerLitre: number }
  | { kind: "MOISTURE_DIFFERENCE"; deltaPct: number };

/**
 * Whether the sequence on offer is one the app can honestly say was EXECUTED.
 *
 * A stored plan plus recorded corrections is an executed sequence. A stored
 * plan with nobody's word on whether it was followed is a PLANNED sequence, and
 * calling it executed would be the exact fabrication the correction model
 * exists to prevent. Both can be borrowed; only one may be described as what
 * the machine did.
 */
export type SequenceBasis = "EXECUTED" | "PLANNED";

export interface StartingPointCandidate {
  roastId: string;
  batch: string;
  roastDate: string;
  lotId: string;
  lotName: string;
  /** The lot's own words. Shown as-is so the operator judges it, not the app. */
  process: string | null;
  machineBatchProfileId: string | null;
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
  cuppingVerdict: string;
  isReference: boolean;
  cupGoal: string | null;
  sequenceBasis: SequenceBasis;
  technicalEligibility: EvidenceEligibility;
  sourceClassification: SourceClassification;
  /** True only when every rule below passed. The UI offers no action otherwise. */
  selectable: boolean;
  /** Plain language, always present when `selectable` is false. */
  notSelectableBecause: string | null;
  /** Transparent reasons, never a ranking number. Missing measurements abstain. */
  facts: readonly StartingPointFact[];
}

/** A roast, materialised for copying, plus the identity facts a human reads. */
export interface StartingPointRoast extends SameLotRoast {
  roastDate: string;
  greenLotId: string;
  cupGoal: string | null;
  sourceClassification: SourceClassification;
  technicalAssessment?: TechnicalRoastAssessment | null;
}

export interface StartingPointLot {
  id: string;
  name: string;
  process: string | null;
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
}

export const sequenceBasisOf = (
  assessment: TechnicalRoastAssessment | null | undefined,
): SequenceBasis =>
  assessment != null &&
  (assessment.mechanicalValidity.corrections === "RECORDED" ||
    assessment.mechanicalValidity.corrections === "CONFIRMED_NONE")
    ? "EXECUTED"
    : "PLANNED";

/**
 * ELIGIBILITY, IN THE ORDER THE ANSWERS MATTER.
 *
 * The mechanical half is `copyUsability` — the SAME function the same-lot copy
 * branch uses. A second definition of "this roast can be turned into a plan"
 * would drift from the first, and the drift would be invisible until a plan
 * came out of it.
 */
export const startingPointEligibility = (
  roast: StartingPointRoast,
  planningProfileId: string | null,
): { selectable: boolean; notSelectableBecause: string | null } => {
  // THE HARD BOUNDARY FIRST. Everything after it is a judgement about a roast
  // that is already known to be numerically comparable; this one is not a
  // judgement at all.
  if (
    planningProfileId == null ||
    roast.machineBatchProfileId == null ||
    roast.machineBatchProfileId !== planningProfileId
  )
    return {
      selectable: false,
      notSelectableBecause: "Different batch profile · context only.",
    };

  const source = sourceEligibilityForNumericBasis(roast.sourceClassification);
  if (!source.eligible)
    return { selectable: false, notSelectableBecause: source.reason };

  const mechanical = copyUsability(roast, planningProfileId);
  if (!mechanical.usable)
    return {
      selectable: false,
      notSelectableBecause: mechanical.unusableBecause,
    };

  // The technical assessment can rule a roast OUT. It cannot rule one in:
  // NEEDS_REVIEW stays selectable and is shown, because "nobody has assessed
  // this yet" is a fact for the operator to weigh, not a verdict.
  const technical = technicalEligibilityFor(
    "SAME_LOT_COPY",
    roast.technicalAssessment ?? null,
  );
  if (technical.status === "EXCLUDED")
    return {
      selectable: false,
      notSelectableBecause:
        technical.reasons[0] ?? "Its execution cannot be reconstructed.",
    };

  return { selectable: true, notSelectableBecause: null };
};

const factsFor = (
  candidateLot: StartingPointLot,
  roast: StartingPointRoast,
  target: StartingPointLot,
): StartingPointFact[] => {
  const facts: StartingPointFact[] = [];
  if (roast.isReference) facts.push({ kind: "REFERENCE_ROAST" });
  if (roast.cuppingVerdict === "APPROVED") facts.push({ kind: "APPROVED" });

  // Stated only when the two labels are the SAME label. There is no fact for
  // "related process", because the app has no way to know one.
  if (sameProcessLabel(candidateLot.process, target.process))
    facts.push({ kind: "SAME_EXACT_PROCESS" });

  // ABSTENTION, the same rule the shortlist's NEAREST_DENSITY follows: a
  // missing measurement answers nothing. It must never become a zero
  // difference, which would read as "identical" — the strongest claim of all.
  if (
    candidateLot.densityGramsPerLitre != null &&
    target.densityGramsPerLitre != null
  )
    facts.push({
      kind: "DENSITY_DIFFERENCE",
      deltaGramsPerLitre:
        candidateLot.densityGramsPerLitre - target.densityGramsPerLitre,
    });

  if (candidateLot.moisturePct != null && target.moisturePct != null)
    facts.push({
      kind: "MOISTURE_DIFFERENCE",
      deltaPct: Number(
        (candidateLot.moisturePct - target.moisturePct).toFixed(2),
      ),
    });

  return facts;
};

/**
 * Distance on one axis, or null when either side did not measure it.
 *
 * Null is ABSTENTION and sorts last on that axis alone — never a MID band and
 * never a zero. A coffee whose density nobody recorded has not answered the
 * density question; it has not answered it "averagely".
 */
const distance = (a: number | null, b: number | null): number | null =>
  a == null || b == null ? null : Math.abs(a - b);

const byAbstainingDistance = (a: number | null, b: number | null): number => {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
};

/**
 * DETERMINISTIC ORDERING, NOT A SCORE.
 *
 * Each line is a fact that can be stated on its own, and the list says exactly
 * how they are traded off — which is the thing a weighted score hides. Process
 * name is deliberately absent: matching labels is shown as a fact for the
 * operator to read and is never allowed to move a row up the list, because
 * doing so would be the app quietly asserting that the label predicts
 * behaviour.
 */
export const compareCandidates = (
  target: StartingPointLot,
  lotOf: (candidate: StartingPointCandidate) => StartingPointLot | null,
) =>
  (a: StartingPointCandidate, b: StartingPointCandidate): number => {
    if (a.selectable !== b.selectable) return a.selectable ? -1 : 1;
    if (a.isReference !== b.isReference) return a.isReference ? -1 : 1;

    const approved = (c: StartingPointCandidate) =>
      c.cuppingVerdict === "APPROVED" ? 0 : 1;
    if (approved(a) !== approved(b)) return approved(a) - approved(b);

    const lotA = lotOf(a);
    const lotB = lotOf(b);
    const density = byAbstainingDistance(
      distance(lotA?.densityGramsPerLitre ?? null, target.densityGramsPerLitre),
      distance(lotB?.densityGramsPerLitre ?? null, target.densityGramsPerLitre),
    );
    if (density !== 0) return density;

    const moisture = byAbstainingDistance(
      distance(lotA?.moisturePct ?? null, target.moisturePct),
      distance(lotB?.moisturePct ?? null, target.moisturePct),
    );
    if (moisture !== 0) return moisture;

    // Recency is the WEAK tiebreak it says it is, and the roast id after it
    // exists so the same log always produces the same list.
    if (a.roastDate !== b.roastDate) return a.roastDate < b.roastDate ? 1 : -1;
    return a.roastId.localeCompare(b.roastId);
  };

/**
 * Every roast of another coffee, judged and ordered.
 *
 * Roasts of the CURRENT lot are absent on purpose: the same-lot branch already
 * owns them, with stronger rules, and offering the same roast through two
 * mechanisms with two different meanings is how a borrowed guess would end up
 * impersonating same-lot evidence.
 */
export const startingPointCandidates = (input: {
  target: StartingPointLot;
  planningProfileId: string;
  roasts: readonly StartingPointRoast[];
  lotById: (id: string) => StartingPointLot | null;
}): StartingPointCandidate[] => {
  const { target, planningProfileId, roasts, lotById } = input;
  const lots = new Map<string, StartingPointLot>();

  const candidates = roasts.flatMap((roast): StartingPointCandidate[] => {
    if (roast.greenLotId === target.id) return [];
    const lot = lotById(roast.greenLotId);
    if (!lot) return [];
    lots.set(roast.id, lot);
    const eligibility = startingPointEligibility(roast, planningProfileId);
    return [{
      roastId: roast.id,
      batch: roast.batch,
      roastDate: roast.roastDate,
      lotId: lot.id,
      lotName: lot.name,
      process: processLabel(lot.process),
      machineBatchProfileId: roast.machineBatchProfileId,
      densityGramsPerLitre: lot.densityGramsPerLitre,
      moisturePct: lot.moisturePct,
      cuppingVerdict: roast.cuppingVerdict,
      isReference: roast.isReference,
      cupGoal: roast.cupGoal,
      sequenceBasis: sequenceBasisOf(roast.technicalAssessment),
      technicalEligibility: technicalEligibilityFor(
        "SAME_LOT_COPY",
        roast.technicalAssessment ?? null,
      ),
      sourceClassification: roast.sourceClassification,
      selectable: eligibility.selectable,
      notSelectableBecause: eligibility.notSelectableBecause,
      facts: factsFor(lot, roast, target),
    }];
  });

  return candidates.sort(
    compareCandidates(target, (candidate) => lots.get(candidate.roastId) ?? null),
  );
};

export const startingPointHistory = (input: {
  target: StartingPointLot;
  planningProfileId: string;
  roasts: readonly { greenLotId: string; machineBatchProfileId: string | null }[];
  lotById: (id: string) => StartingPointLot | null;
}): StartingPointHistory => {
  const { target, planningProfileId, roasts, lotById } = input;
  const label = processLabel(target.process);

  const carriesLabel = (greenLotId: string): boolean =>
    sameProcessLabel(lotById(greenLotId)?.process ?? null, label);

  return {
    processLabel: label,
    processRoastedBefore: roasts.some((roast) => carriesLabel(roast.greenLotId)),
    processRoastedOnThisProfile: roasts.some(
      (roast) =>
        roast.machineBatchProfileId === planningProfileId &&
        carriesLabel(roast.greenLotId),
    ),
    lotRoastedBefore: roasts.some((roast) => roast.greenLotId === target.id),
    lotRoastedOnThisProfile: roasts.some(
      (roast) =>
        roast.greenLotId === target.id &&
        roast.machineBatchProfileId === planningProfileId,
    ),
  };
};
