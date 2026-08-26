import {
  addClockRanges,
  formatRange,
  parseRange,
} from "../../../../entities/measurement";
import { CUP_GOALS, CUP_GOAL_META } from "../../../../entities/roast/cup-goal";
import type {
  ResolvePlanAction,
  ResolvePlanResponse,
} from "../../../../shared/api/contracts";
import { EMPTY } from "../../../../shared/lib/format";
import { withoutResolvedPlan, type PlanDraft } from "../../lib/plan-draft";
import {
  BIASES,
  BIAS_LABEL,
  type MachineBatchProfile,
} from "../../../../entities/roast/batch-profile";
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
  machineProfileError,
  onBack,
  onSkip,
  onSave,
  onRunSheet,
  saving,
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
  machineProfileError: string | null;
  onBack: () => void;
  onSkip: () => void;
  onSave: () => void;
  onRunSheet: () => void;
  saving: boolean;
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
          {configuredProfile
            ? ` · ${configuredProfile.nominalBatchSizeG} g on ${selectedMachine?.name ?? "the selected machine"}`
            : " · no batch profile chosen yet"}
        </span>
      </div>

      {draft.machineBatchProfileId ? (
        <PlanningState
          resolution={resolution}
          loading={resolutionLoading}
          error={resolutionError}
          onResolveAction={onResolveAction}
        />
      ) : null}

      <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          First charge
        </span>
        <div className="flex flex-wrap gap-2">
          {BIASES.map((value) => {
            const on = draft.chargeBias === value;
            const target = configuredProfile?.charge[value].value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                disabled={!hasResolvedPlan}
                // A DECISION, not a property of the coffee. The temperature
                // beside it comes from the SELECTED PROFILE, so the same choice
                // reads differently at 600 g and at 1000 g — which is the whole
                // reason the bias and the number are separate things.
                onClick={() =>
                  onChange({
                    ...draft,
                    chargeBias: value,
                    chargeTempC: target ? String(target.value) : "",
                  })
                }
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap disabled:cursor-default disabled:opacity-50 ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {BIAS_LABEL[value]}
                {target ? ` · ${target.value}°` : ""}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col">
        <div className="grid grid-cols-[1fr_auto] items-baseline gap-4 px-6 pt-4 pb-2 sm:px-8">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Expected milestones
          </span>
          {/* The cup goal's bands are authored constants with no source. Say
              so rather than letting them read as a measured target. */}
          <span className="font-mono text-11 text-brass">
            starting estimate · heuristic
          </span>
        </div>

        <div className="grid grid-cols-[1fr_220px] gap-4 rule-b-ink px-6 pb-2 sm:px-8">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Phase
          </span>
          <span className="text-right text-9 font-semibold tracking-caps-md uppercase text-muted">
            Expected
          </span>
        </div>

        <PhaseRow
          label="Charge"
          unit="°C"
          value={draft.chargeTempC}
          disabled={!hasResolvedPlan}
          onChange={(next) => onChange({ ...draft, chargeTempC: next })}
        />
        <PhaseRow
          label="Drying"
          unit="min"
          value={draft.drying}
          disabled={!hasResolvedPlan}
          onChange={(next) => onChange({ ...draft, drying: next })}
        />
        <PhaseRow
          label="Maillard"
          unit="min"
          value={draft.maillard}
          disabled={!hasResolvedPlan}
          onChange={(next) => onChange({ ...draft, maillard: next })}
        />
        <PhaseRow
          label="First crack (projected)"
          unit="min"
          value={firstCrack ? formatRange(firstCrack) : EMPTY}
        />
        <PhaseRow
          label="Development"
          unit="min"
          value={draft.development}
          disabled={!hasResolvedPlan}
          onChange={(next) => onChange({ ...draft, development: next })}
        />
        {/* Editable. The per-goal value is a recommendation the cup goal seeds,
            not a derived quantity — unlike first crack, which really is drying
            + Maillard and would be a lie to let anyone type into. */}
        <PhaseRow
          label="ΔBT"
          unit="°C"
          value={draft.deltaBtC}
          disabled={!hasResolvedPlan}
          onChange={(next) => onChange({ ...draft, deltaBtC: next })}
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
          <p className="font-mono text-10 text-status-resting">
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

      </div>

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
          className="shrink-0 cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase disabled:cursor-default disabled:opacity-50"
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

function PlanningState({
  resolution,
  loading,
  error,
  onResolveAction,
}: {
  resolution: ResolvePlanResponse | null;
  loading: boolean;
  error: string | null;
  onResolveAction: (action: ResolvePlanAction) => void;
}) {
  if (loading)
    return (
      <p className="rule-b-ink px-6 py-3 font-mono text-10 text-muted sm:px-8" aria-live="polite">
        Resolving from this profile and lot history…
      </p>
    );

  if (error)
    return (
      <p className="rule-b-ink px-6 py-3 font-mono text-10 text-status-resting sm:px-8" role="alert">
        {error}
      </p>
    );

  if (!resolution) return null;

  if (resolution.status === "PLANNING_UNAVAILABLE")
    return (
      <p className="rule-b-ink px-6 py-3 text-11 text-muted sm:px-8">
        {resolution.planningUnavailableBecause ??
          "This profile cannot create an automatic first-roast plan."}
      </p>
    );

  if (resolution.status === "NEEDS_USER_CHOICE") {
    const mayStartFresh = resolution.actions.some(
      (action) => action.kind === "START_FRESH_FROM_PROFILE",
    );
    return (
      <section className="rule-b-ink px-6 py-3 sm:px-8" aria-live="polite">
        <p className="text-11 font-semibold">
          {resolution.basis.kind === "SEVERAL_APPROVED_CHOOSE_ONE"
            ? "Choose which approved roast to build on, or start fresh."
            : "This profile has history for this lot, but none can become a plan automatically."}
        </p>
        {resolution.sameLotHistory.length > 0 ? (
          <ul className="mt-2 flex flex-col gap-1">
            {resolution.sameLotHistory.map((roast) => (
              <li key={roast.roastId} className="font-mono text-10 text-muted">
                {roast.batch}
                {roast.unusableBecause ? ` · ${roast.unusableBecause}` : " · available"}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {resolution.choices?.map((choice) => (
            <button
              key={choice.roastId}
              type="button"
              onClick={() =>
                onResolveAction({ kind: "BUILD_ON_ROAST", roastId: choice.roastId })
              }
              className="cursor-pointer rule-ink bg-transparent px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase"
            >
              Build on {choice.batch}
            </button>
          ))}
          {mayStartFresh ? (
            <button
              type="button"
              onClick={() => onResolveAction({ kind: "START_FRESH_FROM_PROFILE" })}
              className="cursor-pointer rule-ink bg-transparent px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase"
            >
              Start fresh from this profile
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  const copied = resolution.sameLotPlanBasis;
  const correction = resolution.historyCorrection;
  return (
    <section className="rule-b-ink px-6 py-3 sm:px-8" aria-live="polite">
      <p className="text-11 font-semibold">
        {copied
          ? `Built on ${copied.sourceBatch} at profile revision ${copied.sourceProfileRevision}.`
          : `${resolution.decision.heuristicId} ${resolution.decision.heuristicVersion} · profile revision ${resolution.profileRevision}`}
      </p>
      {correction?.corrected.length ? (
        <p className="mt-1 font-mono text-10 text-muted">
          History corrected {correction.corrected.join(" and ")} after shortlist and eligibility checks.
        </p>
      ) : resolution.relevantLots.length > 0 ? (
        <p className="mt-1 font-mono text-10 text-muted">
          {resolution.relevantLots.length} relevant lot{resolution.relevantLots.length === 1 ? "" : "s"} reviewed; voting gates did not change both green-property biases.
        </p>
      ) : null}
    </section>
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
  onChange,
  disabled = false,
}: {
  label: string;
  unit: string;
  value: string;
  onChange?: (next: string) => void;
  disabled?: boolean;
}) {
  const body = onChange ? (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
      aria-label={label}
      className="w-full rule-b-ink bg-transparent py-1.5 text-right font-mono text-17 outline-none disabled:opacity-50"
    />
  ) : (
    <span className="py-1.5 text-right font-mono text-17 text-muted">
      {value}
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
