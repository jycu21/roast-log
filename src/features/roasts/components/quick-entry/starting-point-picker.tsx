import type {
  ResolvePlanResponse,
  StartingPointCandidate,
  StartingPointsResponse,
} from "../../../../shared/api/contracts";
import { CUP_GOAL_META } from "../../../../entities/roast/cup-goal";
import { EMPTY } from "../../../../shared/lib/format";
import { Badge } from "../../../../shared/ui/badge";

/**
 * "You haven't roasted this before. Start fresh, or borrow a roast you think is
 * analogous?"
 *
 * THE OFFER IS AN OFFER. Start fresh is the default and comes first, because
 * the automatic cold-start plan is what the planner would do on its own and
 * nothing here should make an operator feel they have to go shopping for a
 * roast before they are allowed to work.
 *
 * WHAT THIS SCREEN NEVER SAYS. It does not say two processes are similar, it
 * does not rank by how alike the labels look, and it shows no score. Each row
 * carries facts — the coffee's exact process, its density and moisture beside
 * this coffee's, whether it is a reference, whether it was approved — and the
 * judgement about whether a Honey roast is a fair start for a Red Honey is left
 * where it belongs, with the person who knows both coffees.
 */

const STATUS_LABEL: Record<string, string> = {
  APPROVED: "Approved",
  REJECTED: "Not worth repeating",
  NOT_YET_CUPPED: "Not tasted yet",
};

const signed = (value: number, unit: string, digits = 0): string =>
  value === 0
    ? `same ${unit === " g/L" ? "density" : "moisture"}`
    : `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}${unit}`;

/**
 * A fact, in words, with its quantity intact.
 *
 * "Density +6 g/L from this coffee" is a claim the app can defend. "87%
 * similar" is not, and no wording here is allowed to become one.
 */
const factText = (fact: StartingPointCandidate["facts"][number]): string => {
  switch (fact.kind) {
    case "REFERENCE_ROAST":
      return "Reference";
    case "APPROVED":
      return "Approved";
    // Only ever shown when the two labels are IDENTICAL. There is deliberately
    // no "similar process" copy, because there is no such finding.
    case "SAME_EXACT_PROCESS":
      return "Same exact process";
    case "DENSITY_DIFFERENCE":
      return `Density ${signed(fact.deltaGramsPerLitre, " g/L")} from this coffee`;
    case "MOISTURE_DIFFERENCE":
      return `Moisture ${signed(fact.deltaPct, "%", 1)} from this coffee`;
  }
};

/**
 * What the app can honestly say about why it is asking.
 *
 * THREE DIFFERENT SENTENCES FOR THREE DIFFERENT FACTS. Saying "you have never
 * roasted this process" when the truth is "you have, but not at this batch
 * size" would be a small lie with a large consequence: it would make an
 * operator think they have no history when they have plenty.
 *
 * Only the genuinely-new process earns a caps headline of its own. The other
 * two are a sentence, because the plan basis directly above already reads "NEW
 * COFFEE" and a second identical heading under it says nothing twice.
 */
const noBasisHeadline = (
  history: StartingPointsResponse["history"],
): { headline: string | null; detail: string } => {
  if (history.processLabel != null && !history.processRoastedBefore)
    return {
      headline: "New process",
      detail: `${history.processLabel} — you haven't roasted this process before.`,
    };

  // Roasted, but not at this batch size. The distinction matters: cross-profile
  // history is real history and is simply not numerically usable here.
  if (history.processLabel != null && !history.processRoastedOnThisProfile)
    return { headline: null, detail: "No usable history for this batch profile." };

  return { headline: null, detail: "No established history for this coffee." };
};

export function StartingPointOffer({
  history,
  onOpen,
  onStartFresh,
}: {
  history: StartingPointsResponse["history"];
  onOpen: () => void;
  onStartFresh: () => void;
}) {
  const { headline, detail } = noBasisHeadline(history);

  return (
    <div className="flex flex-col gap-2 pt-1" data-starting-point-offer="CLOSED">
      <p className="flex flex-wrap items-center gap-2.5">
        {headline ? <Badge tone="brown">{headline}</Badge> : null}
        <span className="text-12 text-muted">{detail}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {/* Start fresh FIRST. It is what the planner already did, and the plan
            on screen is already that plan — this button only makes the choice
            explicit and re-resolves it from the profile alone. */}
        <OfferButton onClick={onStartFresh}>Start fresh</OfferButton>
        <OfferButton onClick={onOpen}>Choose previous roast</OfferButton>
      </div>
    </div>
  );
}

export function StartingPointList({
  candidates,
  loading,
  error,
  onClose,
  onUse,
  profileLabel,
}: {
  candidates: readonly StartingPointCandidate[] | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onUse: (roastId: string) => void;
  profileLabel: (profileId: string | null) => string | null;
}) {
  if (loading || (candidates === null && error === null))
    return (
      <span className="animate-pulse font-mono text-11 tracking-label uppercase text-dim">
        Loading roasts…
      </span>
    );

  if (error)
    return (
      <p className="font-mono text-12 text-status-resting" role="alert">
        {error}
      </p>
    );

  const rows = candidates ?? [];
  const selectable = rows.filter((row) => row.selectable);

  return (
    <div className="flex flex-col gap-2.5" data-starting-point-offer="OPEN">
      <p className="text-11 text-muted">
        {selectable.length === 0
          ? "No previous roast on this batch profile can be used as a starting point."
          : `${selectable.length} roast${selectable.length === 1 ? "" : "s"} on this batch profile can be borrowed. Choosing one is your judgement, not a finding of this app.`}
      </p>

      <ul className="flex flex-col gap-2">
        {rows.map((candidate) => (
          <CandidateRow
            key={candidate.roastId}
            candidate={candidate}
            onUse={onUse}
            profileLabel={profileLabel}
          />
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <OfferButton onClick={onClose}>Cancel</OfferButton>
      </div>
    </div>
  );
}

function CandidateRow({
  candidate,
  onUse,
  profileLabel,
}: {
  candidate: StartingPointCandidate;
  onUse: (roastId: string) => void;
  profileLabel: (profileId: string | null) => string | null;
}) {
  const profile = profileLabel(candidate.machineBatchProfileId);
  /**
   * ABSTENTION, READ FROM THE ANSWER RATHER THAN RECOMPUTED.
   *
   * A difference fact exists only when BOTH coffees recorded the measurement,
   * so its absence IS the caveat. An earlier draft worked the current coffee's
   * density out of the decision's feature list instead — which is empty on a
   * borrowed plan, so every row would have claimed the comparison was
   * impossible the moment the operator went back to change their choice.
   */
  const compared = new Set(candidate.facts.map((fact) => fact.kind));
  return (
    <li
      className="flex flex-col gap-1 rule-b-hair py-3"
      data-candidate={candidate.roastId}
      data-selectable={candidate.selectable ? "YES" : "NO"}
    >
      <span className="text-12 font-semibold tracking-slight">
        {candidate.lotName}
      </span>
      <span className="text-11 text-muted">
        {/* The lot's own process label, verbatim, beside the batch code. What
            it means next to this coffee's label is the operator's call. */}
        {[
          candidate.process ?? "Process not recorded",
          `Batch ${candidate.batch}`,
          candidate.roastDate,
        ].join(" · ")}
      </span>
      <span className="text-11 text-muted">
        {[
          profile,
          candidate.densityGramsPerLitre != null
            ? `Density ${candidate.densityGramsPerLitre} g/L`
            : "Density not measured",
          candidate.moisturePct != null
            ? `Moisture ${candidate.moisturePct}%`
            : "Moisture not measured",
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span className="text-11 text-muted">
        {[
          STATUS_LABEL[candidate.cuppingVerdict] ?? candidate.cuppingVerdict,
          candidate.isReference ? "Reference" : null,
          candidate.cupGoal
            ? `Cup goal ${CUP_GOAL_META[candidate.cupGoal as keyof typeof CUP_GOAL_META]?.label ?? candidate.cupGoal}`
            : null,
          // Stated on every row, because "what was executed" and "what was
          // planned" are different claims and only one of them is a record of
          // what the machine did.
          candidate.sequenceBasis === "EXECUTED"
            ? "Executed sequence"
            : "Planned sequence · corrections not recorded",
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>

      {candidate.facts.length > 0 ? (
        <span className="text-11 text-dim">
          {candidate.facts.map(factText).join(" · ")}
        </span>
      ) : null}

      {/* Difference facts abstain when either coffee is unmeasured, so say
          plainly that the comparison could not be made rather than leaving a
          gap the reader fills in with "the same". */}
      {compared.has("DENSITY_DIFFERENCE") ? null : (
        <span className="text-11 text-dim">
          Density cannot be compared — one of the two coffees has none recorded.
        </span>
      )}
      {compared.has("MOISTURE_DIFFERENCE") ? null : (
        <span className="text-11 text-dim">
          Moisture cannot be compared — one of the two coffees has none recorded.
        </span>
      )}

      {candidate.selectable ? (
        <div className="pt-1">
          <OfferButton onClick={() => onUse(candidate.roastId)}>
            Use as starting point
          </OfferButton>
        </div>
      ) : (
        // No button at all. A roast on a different batch profile is context;
        // there is no path from here to borrowing its numbers.
        <span className="text-11 text-status-resting">
          {candidate.notSelectableBecause ?? EMPTY}
        </span>
      )}
    </li>
  );
}

/**
 * The confirmation, kept deliberately small.
 *
 * It exists so that selecting a roast is not the same gesture as committing to
 * it, and so the one sentence that matters — this borrows a roast, it does not
 * conclude anything — is read once. It is not a warning modal: borrowing a
 * roast on purpose is a legitimate thing to do, and a wall of red would teach
 * the operator to click past it.
 */
export function ConfirmStartingPoint({
  candidate,
  profileLabel,
  onCancel,
  onConfirm,
}: {
  candidate: StartingPointCandidate;
  profileLabel: (profileId: string | null) => string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const profile = profileLabel(candidate.machineBatchProfileId);
  return (
    <div className="flex flex-col gap-2 pt-1" data-confirm-starting-point={candidate.roastId}>
      <p className="text-12 font-bold tracking-slight">
        Use Roast {candidate.batch} as a starting guess?
      </p>
      <p className="text-12">
        {candidate.lotName}
        {candidate.process ? ` · ${candidate.process}` : ""}
        {profile ? ` · ${profile}` : ""}
      </p>
      <p className="text-11 text-muted">
        This borrows the roast as a starting hypothesis. It does not make the two
        processes equivalent, does not make it a reference for this coffee, does
        not approve anything, and changes no machine calibration or rule.
      </p>
      <div className="flex flex-wrap gap-2">
        <OfferButton onClick={onCancel}>Cancel</OfferButton>
        <OfferButton onClick={onConfirm}>Use as starting guess</OfferButton>
      </div>
    </div>
  );
}

/**
 * The borrowed basis, once it is in force, with the way back out.
 *
 * Both exits matter before the roast is logged: an operator who picked the
 * wrong roast must be able to change it or drop it entirely without logging a
 * roast to undo. After the plan is accepted this panel is gone — the basis is
 * part of an immutable snapshot by then, and there is nothing here to change.
 */
export function ChosenStartingPoint({
  chosen,
  onChange,
  onRemove,
}: {
  chosen: NonNullable<NonNullable<ResolvePlanResponse["startingPoint"]>["chosen"]>;
  onChange: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 pt-1" data-chosen-starting-point={chosen.sourceRoastId}>
      <p className="flex flex-wrap items-center gap-2.5">
        <Badge tone="brown">Starting guess</Badge>
        <span className="text-12">
          Borrowed from Roast {chosen.sourceBatch} · {chosen.sourceLotName}
          {chosen.sourceProcess ? ` · ${chosen.sourceProcess}` : ""}
        </span>
      </p>
      <p className="text-11 text-muted">
        Chosen manually. Borrowing does not make the two processes equivalent.
      </p>
      <div className="flex flex-wrap gap-2">
        <OfferButton onClick={onChange}>Choose a different roast</OfferButton>
        <OfferButton onClick={onRemove}>Start fresh instead</OfferButton>
      </div>
    </div>
  );
}

function OfferButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rule-ink bg-transparent px-4 py-3 text-11 font-bold whitespace-nowrap hover:border-brown hover:text-brown-dark"
    >
      {children}
    </button>
  );
}
