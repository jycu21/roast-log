import { useState } from "react";

import type {
  ResolvePlanAction,
  ResolvePlanResponse,
  StartingPointCandidate,
  StartingPointsResponse,
} from "../../../../shared/api/contracts";
import { planBasis, type PlanBasisKind } from "../../lib/plan-basis";
import { Badge, type BadgeTone } from "../../../../shared/ui/badge";
import {
  ChosenStartingPoint,
  ConfirmStartingPoint,
  StartingPointList,
  StartingPointOffer,
} from "./starting-point-picker";

/**
 * "Where this plan comes from" — the planner's own answer, rendered.
 *
 * SHARED BY THE MODAL AND THE PLAN ROAST PAGE, because the answer to "what is
 * this plan built on?" must not be able to differ between two screens showing
 * the same resolve response.
 *
 * NOTHING HERE ASKS THE OPERATOR WHAT KIND OF COFFEE THIS IS. Whether there is
 * a usable same-coffee basis is a fact the server already established from
 * evidence, and it arrives as `basis.kind`; a question like "established or
 * brand new?" would ask a person to assert something the record already knows,
 * and let them assert it wrongly. The one genuinely human choice — borrowing
 * another coffee's roast as a starting hypothesis — is offered only when the
 * server marks it `offerable`.
 */

/** What "charge" and "earlyEnergy" are called out loud. */
const AXIS_LABEL: Record<"charge" | "earlyEnergy", string> = {
  charge: "the charge temperature",
  earlyEnergy: "the early energy",
};

/**
 * Where the numbers below came from, and what to press when the answer is
 * "nothing yet". One block with one caps label in every state, so the section
 * keeps its place in the stack instead of appearing and vanishing as the
 * request resolves.
 *
 * Sentences are set in the body face. `font-mono` in this app marks a figure,
 * a batch code or a clock time — not prose.
 */
export function PlanningState({
  resolution,
  loading,
  error,
  onResolveAction,
  startingPoints,
  startingPointsLoading,
  startingPointsError,
  onBrowseStartingPoints,
  profileLabel,
}: {
  resolution: ResolvePlanResponse | null;
  loading: boolean;
  error: string | null;
  onResolveAction: (action: ResolvePlanAction) => void;
  startingPoints: StartingPointsResponse | null;
  startingPointsLoading: boolean;
  startingPointsError: string | null;
  onBrowseStartingPoints: (browsing: boolean) => void;
  profileLabel: (profileId: string | null) => string | null;
}) {
  return (
    <section
      // Rendered in EVERY state, including the gap between clearing one plan
      // and requesting the next. Returning null here made the section unmount
      // and remount as the roaster clicked between batch sizes, which read as
      // the dialog flickering. The parent only mounts this once a profile is
      // selected, so there is always something to say.
      // `shrink-0` is load-bearing beside the min-height, not decoration. An
      // explicit min-height REPLACES a flex item's automatic minimum size, so
      // it stops being a floor and becomes permission to compress: in the
      // needs-a-choice state this section's content is several hundred pixels
      // tall, it was squashed to 52 and its text overlapped everything below.
      className="flex min-h-[52px] shrink-0 flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8"
      aria-live="polite"
    >
      <span className="text-10 font-bold tracking-eyebrow uppercase text-muted">
        Where this plan comes from
      </span>
      <PlanBasisBody
        resolution={resolution}
        loading={loading}
        error={error}
        onResolveAction={onResolveAction}
        startingPoints={startingPoints}
        startingPointsLoading={startingPointsLoading}
        startingPointsError={startingPointsError}
        onBrowseStartingPoints={onBrowseStartingPoints}
        profileLabel={profileLabel}
      />
    </section>
  );
}

/**
 * The basis, as a tone.
 *
 * Sage is something established — a reference to repeat, this lot's own
 * history. Brown needs you: a coffee with no basis here, a borrowed hypothesis,
 * a choice only a person can make. Neutral is the absence of a plan rather than
 * a kind of one.
 */
const BASIS_TONE: Record<PlanBasisKind, BadgeTone> = {
  REFERENCE: "sage",
  SAME_LOT: "sage",
  DEVELOPMENT: "blue",
  NEW_COFFEE: "brown",
  BORROWED_START: "brown",
  NEEDS_CHOICE: "brown",
  UNAVAILABLE: "neutral",
};

export function PlanBasisBody({
  resolution,
  loading,
  error,
  onResolveAction,
  startingPoints,
  startingPointsLoading,
  startingPointsError,
  onBrowseStartingPoints,
  profileLabel,
}: {
  resolution: ResolvePlanResponse | null;
  loading: boolean;
  error: string | null;
  onResolveAction: (action: ResolvePlanAction) => void;
  startingPoints: StartingPointsResponse | null;
  startingPointsLoading: boolean;
  startingPointsError: string | null;
  onBrowseStartingPoints: (browsing: boolean) => void;
  profileLabel: (profileId: string | null) => string | null;
}) {
  // The app's one loading idiom, borrowed from RoutePending: a pulsing caps
  // token rather than a sentence that has to be read.
  if (loading)
    return (
      <span className="animate-pulse font-mono text-11 tracking-label uppercase text-dim">
        Resolving…
      </span>
    );

  if (error)
    return (
      <p className="font-mono text-12 text-status-resting" role="alert">
        {error}
      </p>
    );

  // Cleared, with the next request already on its way. Says the same thing the
  // loading state says rather than going blank for a frame.
  if (!resolution)
    return (
      <span className="animate-pulse font-mono text-11 tracking-label uppercase text-dim">
        Resolving…
      </span>
    );

  if (resolution.status === "PLANNING_UNAVAILABLE")
    return (
      <p
        className="flex flex-wrap items-center gap-2.5"
        data-basis="UNAVAILABLE"
      >
        <Badge tone="neutral">Unavailable</Badge>
        <span className="text-12 text-muted">
          {resolution.planningUnavailableBecause ??
            "No plan can be generated for this profile."}
        </span>
      </p>
    );

  if (resolution.status === "NEEDS_USER_CHOICE")
    return (
      <NeedsChoice resolution={resolution} onResolveAction={onResolveAction} />
    );

  const copied = resolution.sameLotPlanBasis;
  const correction = resolution.historyCorrection;
  const corrected = correction?.corrected ?? [];
  const basis = planBasis(resolution);
  const startingPoint = resolution.startingPoint;
  return (
    <>
      {/* The category, then the fact. "SAME LOT · Based on Roast 14" answers
          what this plan is and where it came from without opening anything —
          and never in the resolver's own vocabulary. */}
      {basis ? (
        <p className="flex flex-wrap items-center gap-2.5" data-basis={basis.kind}>
          <Badge tone={BASIS_TONE[basis.kind]}>{basis.headline}</Badge>
          <span className="text-12">{basis.detail}</span>
        </p>
      ) : null}
      {/* The revision is only worth a line when it moved: the copied numbers
          were settled against an older version of this profile. */}
      {copied && copied.sourceProfileRevision !== resolution.profileRevision ? (
        <p className="text-11 text-muted">
          The batch profile has been changed since that roast.
        </p>
      ) : null}
      {corrected.length > 0 ? (
        <p className="text-11 text-muted">
          Other lots you have roasted moved{" "}
          {corrected.map((axis) => AXIS_LABEL[axis]).join(" and ")}.
        </p>
      ) : correction?.reason ? (
        <p className="text-11 text-muted">{correction.reason}</p>
      ) : resolution.relevantLots.length > 0 ? (
        <p className="text-11 text-muted">
          {resolution.relevantLots.length} other lot
          {resolution.relevantLots.length === 1 ? "" : "s"} you have roasted{" "}
          {resolution.relevantLots.length === 1 ? "was" : "were"} checked, and
          none of them changed this guess.
        </p>
      ) : null}

      {/* One panel for the whole decision, in every one of its states. Two
          panels — one for "not chosen yet", one for "already chosen" — is what
          made CHANGING a choice a dead end: the button opened the list, and
          nothing was mounted to render it. */}
      {startingPoint && (startingPoint.offerable || startingPoint.chosen) ? (
        <StartingPointOfferPanel
          history={startingPoint.history}
          chosen={startingPoint.chosen}
          offerable={startingPoint.offerable}
          startingPoints={startingPoints}
          loading={startingPointsLoading}
          error={startingPointsError}
          onBrowse={onBrowseStartingPoints}
          onResolveAction={onResolveAction}
          profileLabel={profileLabel}
        />
      ) : null}
    </>
  );
}

/**
 * The offer, the list, the confirmation and the standing choice — four states
 * of ONE decision, in one component.
 *
 * They are together because they share the browsing flag. Splitting the
 * already-chosen state out into its own panel meant "Choose a different roast"
 * set a flag that nothing on screen was listening to, and the operator could
 * remove a borrowed roast but never swap it.
 *
 * The confirmation is separate from the list so that selecting a candidate
 * cannot be the same click that commits to it. Nothing is sent until the second
 * click; cancelling returns to the list with no request made.
 */
function StartingPointOfferPanel({
  history,
  chosen,
  offerable,
  startingPoints,
  loading,
  error,
  onBrowse,
  onResolveAction,
  profileLabel,
}: {
  history: NonNullable<ResolvePlanResponse["startingPoint"]>["history"];
  chosen: NonNullable<ResolvePlanResponse["startingPoint"]>["chosen"];
  offerable: boolean;
  startingPoints: StartingPointsResponse | null;
  loading: boolean;
  error: string | null;
  onBrowse: (browsing: boolean) => void;
  onResolveAction: (action: ResolvePlanAction) => void;
  profileLabel: (profileId: string | null) => string | null;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<StartingPointCandidate | null>(null);

  const close = () => {
    setOpen(false);
    setConfirming(null);
    onBrowse(false);
  };

  const browse = () => {
    setOpen(true);
    onBrowse(true);
  };

  if (confirming)
    return (
      <ConfirmStartingPoint
        candidate={confirming}
        profileLabel={profileLabel}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          const roastId = confirming.roastId;
          close();
          onResolveAction({ kind: "USE_STARTING_POINT", roastId });
        }}
      />
    );

  const list = (
    <StartingPointList
      candidates={startingPoints?.candidates ?? null}
      loading={loading}
      error={error}
      onClose={close}
      onUse={(roastId) =>
        setConfirming(
          startingPoints?.candidates.find((c) => c.roastId === roastId) ?? null,
        )
      }
      profileLabel={profileLabel}
    />
  );

  // Already borrowing. Both ways out stay open until the roast is logged: swap
  // the roast, or drop it and go back to the automatic plan.
  if (chosen)
    return open ? list : (
      <ChosenStartingPoint
        chosen={chosen}
        onChange={browse}
        onRemove={() => onResolveAction({ kind: "START_FRESH_FROM_PROFILE" })}
      />
    );

  // The offer, only on the cold-start path the server marked offerable. The
  // plan above is already the automatic one; this adds a door, it does not
  // block the road.
  if (!offerable) return null;

  return open ? list : (
    <StartingPointOffer
      history={history}
      onOpen={browse}
      // Explicit, and it re-resolves from the profile alone. Nothing the
      // operator looked at on the way here survives the request.
      onStartFresh={() => {
        close();
        onResolveAction({ kind: "START_FRESH_FROM_PROFILE" });
      }}
    />
  );
}

function NeedsChoice({
  resolution,
  onResolveAction,
}: {
  resolution: ResolvePlanResponse;
  onResolveAction: (action: ResolvePlanAction) => void;
}) {
  const startFresh = resolution.actions.find(
    (action) => action.kind === "START_FRESH_FROM_PROFILE",
  );
  return (
    <>
      <p className="flex flex-wrap items-center gap-2.5" data-basis="NEEDS_CHOICE">
        <Badge tone="brown">Needs choice</Badge>
      </p>
      <p className="text-11">
        {resolution.basis.kind === "SEVERAL_APPROVED_CHOOSE_ONE"
          ? "Several past roasts of this lot are worth repeating. Pick the one to build on, or start fresh."
          : "You have roasted this lot on this profile before, but none of those roasts can be turned into a plan."}
      </p>
      {resolution.sameLotHistory.length > 0 ? (
        // The batch code stays mono — it is a code. The reason beside it is a
        // sentence and is set like one.
        <ul className="flex flex-col gap-1.5">
          {resolution.sameLotHistory.map((roast) => (
            <li
              key={roast.roastId}
              className="grid grid-cols-[2.5rem_1fr] gap-2.5 text-11 text-muted"
            >
              <span className="font-mono">{roast.batch}</span>
              <span>
                {roast.unusableBecause ?? "Can be used as the starting point."}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-1 flex flex-wrap gap-2">
        {resolution.choices?.map((choice) => (
          <ChoiceButton
            key={choice.roastId}
            onClick={() =>
              onResolveAction({
                kind: "BUILD_ON_ROAST",
                roastId: choice.roastId,
              })
            }
          >
            Build on {choice.batch}
          </ChoiceButton>
        ))}
        {startFresh ? (
          <ChoiceButton
            onClick={() => onResolveAction({ kind: "START_FRESH_FROM_PROFILE" })}
          >
            {startFresh.label}
          </ChoiceButton>
        ) : null}
      </div>
    </>
  );
}

/**
 * An action, not a chip. It carries the footer's button vocabulary rather than
 * the chip vocabulary used by the charge, machine and cup-goal groups — those
 * are choices you can change all day, these commit the plan to a basis.
 */
function ChoiceButton({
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

