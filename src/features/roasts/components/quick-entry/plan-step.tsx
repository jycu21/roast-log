import { useState } from "react";

import {
  addClockRanges,
  formatRange,
  normaliseRangeText,
  parseRange,
} from "../../../../entities/measurement";
import { CUP_GOALS, CUP_GOAL_META } from "../../../../entities/roast/cup-goal";
import type {
  ResolvePlanAction,
  ResolvePlanResponse,
  StartingPointCandidate,
  StartingPointsResponse,
} from "../../../../shared/api/contracts";
import { EMPTY } from "../../../../shared/lib/format";
import { withoutResolvedPlan, type PlanDraft } from "../../lib/plan-draft";
import {
  BIASES,
  BIAS_LABEL,
  type MachineBatchProfile,
} from "../../../../entities/roast/batch-profile";
import { planBasis, isStartingGuess } from "../../lib/plan-basis";
import type { ExperimentDraft } from "../../lib/experiment-prefill";
import { WhyThisPlan } from "./why-this-plan";
import {
  ChosenStartingPoint,
  ConfirmStartingPoint,
  StartingPointList,
  StartingPointOffer,
} from "./starting-point-picker";
import {
  planningAvailability,
  profilesForMachine,
  selectMachine,
  selectProfile,
  type MachineOption,
  type ProfileOption,
} from "../../lib/machine-selection";

/**
 * The plan step — quick entry's optional second screen.
 *
 * OPTIONAL IS THE POINT. "Skip the plan" sits beside "Save plan" as an equal
 * button, not as a link or an X, because the whole reason quick entry exists is
 * to log a roast in seconds while it is still in the drum. A plan that has to
 * be filled in to get out of the form would defeat the screen it is attached
 * to.
 *
 * The server resolves the selected profile, lot history, cup goal and policy
 * into one immutable decision snapshot. The fields below project that result
 * for the existing editable plan form; they never invent defaults locally.
 */

export function PlanStep({
  draft,
  onChange,
  lotName,
  machines,
  profiles,
  configuredProfile,
  resolution,
  resolutionLoading,
  resolutionError,
  onResolveAction,
  startingPoints,
  startingPointsLoading,
  startingPointsError,
  onBrowseStartingPoints,
  machineProfileError,
  experiment,
  onExperimentChange,
  baselineOptions,
  suggestedChange,
  onBack,
  onSkip,
  onSave,
  onRunSheet,
  saving,
  error,
}: {
  draft: PlanDraft;
  onChange: (next: PlanDraft) => void;
  lotName: string;
  machines: readonly MachineOption[];
  /** Every machine's profiles. Filtered to the selected machine below. */
  profiles: readonly ProfileOption[];
  /** Complete mutable profile state from GET /api/profiles/:profileId. */
  configuredProfile: MachineBatchProfile | null;
  resolution: ResolvePlanResponse | null;
  resolutionLoading: boolean;
  resolutionError: string | null;
  onResolveAction: (action: ResolvePlanAction) => void;
  /** Fetched on demand — nobody pays for a candidate list they never open. */
  startingPoints: StartingPointsResponse | null;
  startingPointsLoading: boolean;
  startingPointsError: string | null;
  onBrowseStartingPoints: (browsing: boolean) => void;
  machineProfileError: string | null;
  /** Null when the roaster is not testing anything, which is the default. */
  experiment: ExperimentDraft | null;
  onExperimentChange: (next: ExperimentDraft | null) => void;
  /** Real roast records. A baseline is chosen, never typed. */
  baselineOptions: readonly { id: string; batch: string; roastDate: string }[];
  suggestedChange: string | null;
  onBack: () => void;
  onSkip: () => void;
  onSave: () => void;
  onRunSheet: () => void;
  saving: boolean;
  /** A refusal from the save. The dialog stays open with everything intact. */
  error: string | null;
}) {
  const machineProfiles = profilesForMachine(profiles, draft.machineId);
  const selectedMachine = machines.find((m) => m.id === draft.machineId) ?? null;
  const selectedProfile =
    machineProfiles.find((p) => p.id === draft.machineBatchProfileId) ?? null;
  const availability = selectedMachine
    ? planningAvailability(selectedMachine, selectedProfile, machineProfiles)
    : ({ available: false, reason: "NO_PROFILE_SELECTED", message: "Choose a machine to plan this roast." } as const);
  const hasResolvedPlan =
    resolution?.status === "RESOLVED" && resolution.resolvedPlan !== null;
  const copiedFrom = hasResolvedPlan ? resolution.sameLotPlanBasis : null;

  // Derived from whatever is currently typed, so the window tracks the boxes.
  const drying = parseRange(draft.drying);
  const maillard = parseRange(draft.maillard);
  const firstCrack =
    drying && maillard ? addClockRanges(drying, maillard) : undefined;

  return (
    // min-h-0 is what lets the scroll area actually shrink inside a flex
    // column; without it the body refuses to be smaller than its content and
    // the dialog grows past the viewport again.
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {/* No batch chip here: the dialog header two lines up already shows it,
          and two identical yellow chips read as two different batches. */}
      <div className="rule-b px-6 py-3 sm:px-8">
        <span className="text-12 text-muted">
          {lotName}
          {/* From the SUMMARY the chips were drawn from, which is already in
              hand — not from the profile still being fetched. Reading the
              fetched one made this line flip to "no batch profile chosen yet"
              for a frame every time the batch size changed. */}
          {selectedProfile
            ? ` · ${selectedProfile.nominalBatchSizeG} g on ${selectedMachine?.name ?? "the selected machine"}`
            : " · no batch profile chosen yet"}
        </span>
      </div>

      {draft.machineBatchProfileId ? (
        <>
          <PlanningState
            resolution={resolution}
            loading={resolutionLoading}
            error={resolutionError}
            onResolveAction={onResolveAction}
            startingPoints={startingPoints}
            startingPointsLoading={startingPointsLoading}
            startingPointsError={startingPointsError}
            onBrowseStartingPoints={onBrowseStartingPoints}
            profileLabel={(id) => {
              const found = profiles.find((option) => option.id === id);
              if (!found) return null;
              const owner = machines.find((m) => m.id === found.machineId);
              return [owner?.name, `${found.nominalBatchSizeG} g`]
                .filter(Boolean)
                .join(" · ");
            }}
          />

          {/* ONE banner, not a badge on every row. Every derived value on an
              uncalibrated profile inherits the same source, so stamping each
              one turned a real caveat into wallpaper. */}
          {isStartingGuess(resolution) ? (
            <p className="rule-b-ink bg-surface px-6 py-2.5 text-11 sm:px-8">
              <span className="font-semibold">Starting guess</span>
              <span className="text-muted">
                {" · "}this batch profile has not been validated yet.
              </span>
            </p>
          ) : null}

          {/* Collapsed. The normal path is choose, glance, roast. */}
          {resolution && resolution.status !== "PLANNING_UNAVAILABLE" ? (
            <WhyThisPlan
              resolution={resolution}
              profile={configuredProfile}
              machineName={selectedMachine?.name ?? null}
            />
          ) : null}
        </>
      ) : null}

      <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          First charge
        </span>
        {/* min-h holds the block's height across the swap below. The chips and
            the sentence that replaces them are different heights, so without it
            everything under this point jumped as a plan resolved. */}
        {/* Same pairing as the planning section above: the min-height holds
            the block steady as a plan resolves, and `shrink-0` stops that
            min-height doubling as licence to squash the content inside it. */}
        <div className="flex min-h-[38px] shrink-0 flex-col justify-center">
        {hasResolvedPlan ? (
          <div className="flex flex-wrap gap-2">
            {BIASES.map((value) => {
              const on = draft.chargeBias === value;
              const target = configuredProfile?.charge[value].value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  // A DECISION, not a property of the coffee. The temperature
                  // beside it comes from the SELECTED PROFILE, so the same
                  // choice reads differently at 600 g and at 1000 g — which is
                  // the whole reason the bias and the number are separate
                  // things.
                  onClick={() =>
                    onChange({
                      ...draft,
                      chargeBias: value,
                      chargeTempC: target ? String(target.value) : "",
                    })
                  }
                  className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                    on ? "bg-ink text-paper" : "bg-transparent"
                  }`}
                >
                  {BIAS_LABEL[value]}
                  {target ? ` · ${target.value}°` : ""}
                </button>
              );
            })}
          </div>
        ) : (
          // The same idiom the machine block uses below: say what is missing
          // rather than show chips that cannot be pressed. A selected chip
          // greyed by `disabled:opacity-50` is half-black, which reads as a
          // third state beside the solid ones two blocks down.
          <p className="text-10 text-muted">
            The charge choice appears once this profile and lot settle into a
            plan.
          </p>
        )}
        </div>
      </div>

      <div className="flex flex-col">
        <div className="grid grid-cols-[1fr_auto] items-baseline gap-4 px-6 pt-4 pb-2 sm:px-8">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Expected milestones
          </span>
          {/* Where the numbers below came from. Nothing is claimed while the
              table is still empty, and a copied plan says which batch it came
              from rather than repeating the heuristic's name. */}
          {hasResolvedPlan ? (
            <span className="font-mono text-11 text-brown">
              {copiedFrom
                ? `copied from batch ${copiedFrom.sourceBatch}`
                : "starting estimate · heuristic"}
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-[1fr_220px] gap-4 rule-b-ink px-6 pb-2 sm:px-8">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Phase
          </span>
          <span className="text-right text-9 font-semibold tracking-caps-md uppercase text-muted">
            Expected
          </span>
        </div>

        {/* Until a plan resolves these rows have no numbers to hold, so they
            render as derived rows — muted text — exactly like first crack.
            A disabled input is a box that still invites a click. */}
        <PhaseRow
          label="Charge"
          unit="°C"
          value={draft.chargeTempC}
          onChange={
            hasResolvedPlan
              ? (next) => onChange({ ...draft, chargeTempC: next })
              : undefined
          }
        />
        <PhaseRow
          label="Drying"
          unit="min"
          kind="clock"
          value={draft.drying}
          onChange={
            hasResolvedPlan
              ? (next) => onChange({ ...draft, drying: next })
              : undefined
          }
        />
        <PhaseRow
          label="Maillard"
          unit="min"
          kind="clock"
          value={draft.maillard}
          onChange={
            hasResolvedPlan
              ? (next) => onChange({ ...draft, maillard: next })
              : undefined
          }
        />
        <PhaseRow
          label="First crack (projected)"
          unit="min"
          value={firstCrack ? formatRange(firstCrack) : EMPTY}
        />
        <PhaseRow
          label="Development"
          unit="min"
          kind="clock"
          value={draft.development}
          onChange={
            hasResolvedPlan
              ? (next) => onChange({ ...draft, development: next })
              : undefined
          }
        />
        {/* Editable. The per-goal value is a recommendation the cup goal seeds,
            not a derived quantity — unlike first crack, which really is drying
            + Maillard and would be a lie to let anyone type into. */}
        <PhaseRow
          label="ΔBT"
          unit="°C"
          value={draft.deltaBtC}
          onChange={
            hasResolvedPlan
              ? (next) => onChange({ ...draft, deltaBtC: next })
              : undefined
          }
        />
      </div>

      <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Machine and batch size
        </span>
        <div className="flex flex-wrap gap-2">
          {machines.map((machine) => {
            const on = draft.machineId === machine.id;
            return (
              <button
                key={machine.id}
                type="button"
                aria-pressed={on}
                // Changing machine drops the profile and every number decided
                // against it. Nothing on screen looks wrong when a stale
                // resolved plan survives, which is exactly why it must not.
                onClick={() => onChange(selectMachine(draft, machine.id))}
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {machine.name}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          {machineProfiles.map((profile) => {
            const on = draft.machineBatchProfileId === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={on}
                aria-label={`${profile.nominalBatchSizeG} g`}
                // Choosing a profile clears everything decided against the old
                // one. The REST operation supplies the next resolved values.
                onClick={() => {
                  const cleared = selectProfile(draft, profile.id, profiles);
                  onChange(cleared);
                }}
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {profile.nominalBatchSizeG} g
              </button>
            );
          })}
        </div>
        {availability.available ? null : (
          // Three situations, three different fixes — author a profile, choose
          // one, or configure a rule. One flat "unavailable" would make a
          // perfectly usable machine look broken.
          <p className="text-10 text-muted">{availability.message}</p>
        )}
        {machineProfileError ? (
          <p className="font-mono text-12 text-status-resting">
            {machineProfileError}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Cup goal
        </span>
        <div className="flex flex-wrap gap-2">
          {CUP_GOALS.map((goal) => {
            const on = draft.cupGoal === goal;
            return (
              <button
                key={goal}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange(withoutResolvedPlan({
                    ...draft,
                    cupGoal: goal,
                  }))
                }
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {CUP_GOAL_META[goal].label}
              </button>
            );
          })}
        </div>
      </div>

      <ExperimentStep
        experiment={experiment}
        onChange={onExperimentChange}
        options={baselineOptions}
        suggestedChange={suggestedChange}
      />

      </div>

      {error ? (
        <p
          role="alert"
          className="rule-t-hair px-6 py-3 font-mono text-12 text-status-resting sm:px-8"
        >
          {error}
        </p>
      ) : null}

      {/* One row, pinned. `flex-nowrap` with a wider dialog rather than letting
          Save wrap onto its own line, which made the primary action look like
          an afterthought below the secondary ones. */}
      <div className="flex flex-nowrap items-center gap-2 rule-t-heavy px-6 py-4 sm:px-8">
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 cursor-pointer rule-soft bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-muted"
        >
          ← Bean
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onSkip}
          disabled={saving}
          className="shrink-0 cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase disabled:opacity-50"
        >
          Skip the plan
        </button>
        <button
          type="button"
          onClick={onRunSheet}
          disabled={!hasResolvedPlan || resolutionLoading}
          className="shrink-0 cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase disabled:opacity-50"
        >
          Run sheet
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving || !hasResolvedPlan || resolutionLoading}
          className="shrink-0 cursor-pointer bg-ink px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-paper disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save plan →"}
        </button>
      </div>
    </div>
  );
}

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
function PlanningState({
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
      <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
        Where this plan comes from
      </span>
      <PlanningStateBody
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

function PlanningStateBody({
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
        className="flex flex-wrap items-baseline gap-2"
        data-basis="UNAVAILABLE"
      >
        <span className="text-9 font-semibold tracking-caps-md uppercase">
          Unavailable
        </span>
        <span className="text-11 text-muted">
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
        <p className="flex flex-wrap items-baseline gap-2" data-basis={basis.kind}>
          <span className="text-9 font-semibold tracking-caps-md uppercase">
            {basis.headline}
          </span>
          <span className="text-11 text-muted">{basis.detail}</span>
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
      <p
        className="flex flex-wrap items-baseline gap-2"
        data-basis="NEEDS_CHOICE"
      >
        <span className="text-9 font-semibold tracking-caps-md uppercase">
          Needs choice
        </span>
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
      className="cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase"
    >
      {children}
    </button>
  );
}

/**
 * One row of the phase table. A row without `onChange` is derived and renders
 * as muted text rather than a disabled input — a greyed-out box invites a click
 * that will never do anything.
 */
function PhaseRow({
  label,
  unit,
  value,
  kind = "number",
  onChange,
}: {
  label: string;
  unit: string;
  value: string;
  /** Which shape the bounds are, so blur can tidy them correctly. */
  kind?: "clock" | "number";
  onChange?: (next: string) => void;
}) {
  const body = onChange ? (
    <input
      value={value}
      // Typing is left ALONE. A range has two bounds and one caret between
      // them, and re-deriving it on every keystroke is what turned "3" into
      // "3–3" (HANDOFF.md §6). Tidying waits for blur, where there is no
      // half-typed value to fight.
      onChange={(event) => onChange(event.target.value)}
      onBlur={(event) => onChange(normaliseRangeText(event.target.value, kind))}
      aria-label={label}
      inputMode="numeric"
      className="w-full rule-b-ink bg-transparent py-1.5 text-right font-mono text-17 outline-none"
    />
  ) : (
    // The transparent rule matches the editable row's 1px underline. Six rows
    // swapping between input and text otherwise moved the dialog by 6px every
    // time a plan resolved.
    <span className="border-b border-transparent py-1.5 text-right font-mono text-17 text-muted">
      {value || EMPTY}
    </span>
  );

  return (
    <div className="grid grid-cols-[1fr_220px] items-center gap-4 rule-b px-6 py-2.25 sm:px-8">
      <span className="text-15 font-semibold tracking-slight">
        {label}{" "}
        <span className="text-9 font-semibold tracking-label-lg uppercase text-faint">
          {unit}
        </span>
      </span>
      {body}
    </div>
  );
}


/**
 * "Testing something?" — quick entry's one optional extra, OFF by default.
 *
 * Quick entry exists to log a roast in seconds with a drum lever in the other
 * hand. So this is a single switch that adds NOTHING to the screen until it is
 * turned on, and three fields when it is: what you think will happen, which
 * roast you are testing against, and what you changed.
 *
 * THE PLAN IS ALREADY DECIDED. Describing an experiment cannot re-resolve it
 * and cannot edit a resolved value to match the prose — the accepted plan is
 * what the roast will run on either way.
 */
function ExperimentStep({
  experiment,
  onChange,
  options,
  suggestedChange,
}: {
  experiment: ExperimentDraft | null;
  onChange: (next: ExperimentDraft | null) => void;
  options: readonly { id: string; batch: string; roastDate: string }[];
  suggestedChange: string | null;
}) {
  const on = experiment !== null;

  return (
    <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
      <label className="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={on}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? { hypothesis: "", baselineRoastId: null, intendedChange: "" }
                : null,
            )
          }
          className="size-3.5 accent-ink"
        />
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Testing something?
        </span>
      </label>

      {experiment === null ? null : (
        <div className="flex flex-col gap-3 pt-1">
          <label className="flex flex-col gap-1">
            <span className="text-9 tracking-label uppercase text-muted">
              What do you expect?
            </span>
            <input
              value={experiment.hypothesis}
              aria-label="Hypothesis"
              onChange={(event) =>
                onChange({ ...experiment, hypothesis: event.target.value })
              }
              placeholder="A gentler charge will keep more acidity"
              className="rule-b-soft bg-transparent py-1.5 text-13 outline-none"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-9 tracking-label uppercase text-muted">
              Compared with
            </span>
            {options.length === 0 ? (
              <p className="text-11 text-dim">
                No earlier roast to test against yet. You can still describe the
                test and pick a baseline later.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={experiment.baselineRoastId === option.id}
                    onClick={() =>
                      onChange({ ...experiment, baselineRoastId: option.id })
                    }
                    className={`cursor-pointer rule-ink px-3 py-1.5 text-9 font-semibold tracking-label uppercase ${
                      experiment.baselineRoastId === option.id
                        ? "bg-ink text-paper"
                        : "bg-transparent"
                    }`}
                  >
                    Batch {option.batch}
                  </button>
                ))}
              </div>
            )}
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-9 tracking-label uppercase text-muted">
              What did you change?
            </span>
            <input
              value={experiment.intendedChange}
              aria-label="Intended change"
              onChange={(event) =>
                onChange({ ...experiment, intendedChange: event.target.value })
              }
              placeholder="Maillard target −15 s"
              className="rule-b-soft bg-transparent py-1.5 text-13 outline-none"
            />
            {/* Filled in from two windows that are BOTH already on screen. The
                operator confirms or rewrites it; nothing reads it back. */}
            {suggestedChange && experiment.intendedChange !== suggestedChange ? (
              <button
                type="button"
                onClick={() =>
                  onChange({ ...experiment, intendedChange: suggestedChange })
                }
                className="w-fit cursor-pointer text-10 text-brown underline"
              >
                Use {suggestedChange}
              </button>
            ) : null}
          </label>

          <p className="text-10 text-muted">
            Recorded beside the roast. It changes nothing about the plan above,
            and no rule for future roasts.
          </p>
        </div>
      )}
    </div>
  );
}
