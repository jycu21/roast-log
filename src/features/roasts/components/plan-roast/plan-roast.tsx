import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Coffee } from "lucide-react";

import { api } from "../../../../shared/api/client";
import type { GreenLot, ResolvePlanResponse } from "../../../../shared/api/contracts";
import { PageHeader } from "../../../../shared/ui/page-header";
import { Section } from "../../../../shared/ui/section";
import { Badge } from "../../../../shared/ui/badge";
import { RoutePending } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import { EMPTY } from "../../../../shared/lib/format";
import {
  MotionSwap,
  type MotionDirection,
} from "../../../../shared/ui/motion-swap";
import { CUP_GOALS, CUP_GOAL_META } from "../../../../entities/roast/cup-goal";

import { usePlanResolution } from "../../hooks/use-plan-resolution";
import { useRoastContext } from "../../hooks/use-roast-api";
import { usePlannableLots } from "../../hooks/use-plannable-lots";
import {
  newPlanDraft,
  draftToPlan,
  withResolvedPlan,
  withoutResolvedPlan,
  type PlanDraft,
} from "../../lib/plan-draft";
import {
  planningAvailability,
  profilesForMachine,
  selectMachine,
  selectProfile,
  type ProfileOption,
} from "../../lib/machine-selection";
import { PlanBasisBody } from "../quick-entry/plan-basis-panel";
import { WhyThisPlan } from "../quick-entry/why-this-plan";
import { IntentionalChange } from "./intentional-change";
import { AcceptedPlan } from "./accepted-plan";
import {
  experimentReady,
  planDifferenceSentence,
  type ExperimentDraft,
} from "../../lib/experiment-prefill";
import type { RoastListRow } from "../../../../shared/api/contracts";

/**
 * Plan a roast — the full-page flow.
 *
 * THE PRODUCT LOOP STARTS AT THE COFFEE, so this screen does too: a green lot,
 * then the machine and the exact batch profile it will run on, then what the
 * cup is aimed at. Everything after that is the planner's answer, not a
 * question.
 *
 * WHAT THIS SCREEN NEVER ASKS. It does not ask whether the coffee is
 * "established" or "brand new". Whether a usable same-coffee basis exists on
 * this exact MachineBatchProfile is a fact the server derives from the record,
 * and it arrives in the resolve response; asking a person to assert it would
 * let them assert it wrongly and would put a second, softer answer beside the
 * one the plan was actually built from.
 *
 * The one human choice on this path is borrowing ANOTHER coffee's roast as a
 * starting hypothesis, and it is offered only where the server says it can be —
 * see plan-basis-panel.
 *
 * NO PLANNING HAPPENS HERE. History precedence, green-measurement effects,
 * cup-goal offsets and borrowing eligibility all live behind
 * `POST /api/plans/resolve`. This component gathers inputs, asks, and renders.
 */

/**
 * The steps, in order. Intentional change is CONDITIONAL — see `steps` below.
 *
 * It is a step and not a field because it is a decision with its own base: you
 * are changing one thing about a roast you already ran. Where there is no such
 * roast there is nothing to change, and the step is not offered at all.
 */
const BASE_STEPS = ["First inputs", "Starting approach", "Why this plan"] as const;
const CHANGE_STEP = "Intentional change";
const ACCEPT_STEP = "Accepted plan";

export function PlanRoast({
  lotId: initialLotId,
  onDone,
}: {
  /** Preselected when you arrive from a lot. The coffee is already the context. */
  lotId?: string | undefined;
  onDone: (roastId: string) => void;
}) {
  const navigate = useNavigate();
  const { lots, loading: lotsLoading, error: lotsError } = usePlannableLots();
  const { data: context } = useRoastContext();

  const [step, setStep] = useState(0);
  const [motionDirection, setMotionDirection] =
    useState<MotionDirection>("forward");
  const [lotId, setLotId] = useState<string | null>(initialLotId ?? null);
  const [draft, setDraft] = useState<PlanDraft>(() => newPlanDraft());
  /**
   * The weight this roast is PLANNED at, in grams.
   *
   * Kept beside the draft rather than in it: the plan's numbers all belong to
   * the batch profile, and the profile is chosen by identity. This is what will
   * actually go on the scale, and it is stored on the roast — never used to
   * look a profile up.
   */
  const [plannedGrams, setPlannedGrams] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // OFF by default, and null rather than an empty draft: a roast that is simply
  // the next one does not need a hypothesis attached to it.
  const [experiment, setExperiment] = useState<ExperimentDraft | null>(null);
  const [baselineOptions, setBaselineOptions] = useState<RoastListRow[]>([]);
  const [baselineMaillard, setBaselineMaillard] = useState<string | null>(null);

  const planning = usePlanResolution({
    // The planner is asked as soon as there is something to ask about, so the
    // starting approach is already resolved when the operator reaches step 2.
    enabled: true,
    machineId: draft.machineId,
    profileId: draft.machineBatchProfileId,
    greenLotId: lotId,
    cupGoal: draft.cupGoal,
    noLotMessage: "Choose a green lot to plan this roast.",
    onMachinesLoaded: useCallback((lastUsedMachineId: string | null) => {
      if (!lastUsedMachineId) return;
      setDraft((current) =>
        current.machineId === null
          ? selectMachine(current, lastUsedMachineId)
          : current,
      );
    }, []),
    onResolved: useCallback((resolved: ResolvePlanResponse) => {
      setDraft((current) =>
        current.machineBatchProfileId === resolved.machineBatchProfileId &&
        current.cupGoal === resolved.cupGoal
          ? withResolvedPlan(current, resolved)
          : current,
      );
    }, []),
  });

  const lot = lots.find((candidate) => candidate.id === lotId) ?? null;
  const machineProfiles = profilesForMachine(planning.profiles, draft.machineId);
  const machine =
    planning.machines.find((option) => option.id === draft.machineId) ?? null;
  const profile =
    machineProfiles.find((option) => option.id === draft.machineBatchProfileId) ??
    null;
  const availability = machine
    ? planningAvailability(machine, profile, machineProfiles)
    : ({
        available: false,
        reason: "NO_PROFILE_SELECTED",
        message: "Choose a machine to plan this roast.",
      } as const);

  const resolution = planning.resolution;
  const resolved =
    resolution?.status === "RESOLVED" && resolution.resolvedPlan !== null;

  /**
   * The intentional-change step exists only when the plan HAS a same-coffee
   * roast under it. That is the server's `sameLotPlanBasis`, not a guess: a
   * cold start has nothing to depart from, and a borrowed starting guess is
   * already somebody's hypothesis about another coffee.
   */
  const canDevelop = resolution?.sameLotPlanBasis != null;
  const steps = useMemo(
    () =>
      canDevelop
        ? [...BASE_STEPS, CHANGE_STEP, ACCEPT_STEP]
        : [...BASE_STEPS, ACCEPT_STEP],
    [canDevelop],
  );
  // The step list can shrink under the operator — changing profile can remove
  // the base roast — so never sit past the end of it.
  const current = Math.min(step, steps.length - 1);
  const label = steps[current]!;
  const moveToStep = (next: number) => {
    setMotionDirection(next < current ? "back" : "forward");
    setStep(next);
  };

  /**
   * How a batch profile is NAMED on screen.
   *
   * The machine and the profile's own nominal batch size, both read from the
   * record. The backend exposes no durable display label for a
   * MachineBatchProfile and this does not invent one — it states two facts that
   * already exist, and the identity everything downstream uses stays the
   * profile id.
   */
  const profileLabel = useMemo(
    () =>
      (id: string | null): string | null => {
        const found = planning.profiles.find((option) => option.id === id);
        if (!found) return null;
        const owner = planning.machines.find((m) => m.id === found.machineId);
        return [owner?.name, `${found.nominalBatchSizeG} g batch profile`]
          .filter(Boolean)
          .join(" · ");
      },
    [planning.machines, planning.profiles],
  );

  /**
   * The roasts a baseline can be chosen FROM — real records, never typed ids.
   *
   * This lot's own batches, because "the same coffee, roasted differently" is
   * what a test is almost always against. Read only once the operator turns the
   * test on; nobody pays for a list they never open.
   */
  const experimentOpen = experiment !== null;
  const lotSlug = lot?.slug ?? null;
  useEffect(() => {
    if (!experimentOpen) return;
    let live = true;
    void api
      .roasts(lotSlug ? { filter: { lotSlugs: [lotSlug] }, first: 8 } : { first: 8 })
      .then((read) => {
        if (live) setBaselineOptions(read.rows);
      })
      .catch(() => {
        if (live) setBaselineOptions([]);
      });
    return () => {
      live = false;
    };
  }, [experimentOpen, lotSlug]);

  /**
   * The baseline's own Maillard window, read from its saved plan.
   *
   * Only so the difference between two ALREADY-DECIDED windows can be offered
   * as a sentence. A baseline with no saved plan simply offers nothing.
   */
  const baselineRoastId = experiment?.baselineRoastId ?? null;
  useEffect(() => {
    setBaselineMaillard(null);
    if (baselineRoastId === null) return;
    let live = true;
    void api
      .roast(baselineRoastId)
      .then((read) => {
        if (live) setBaselineMaillard(read.plan?.maillard.display ?? null);
      })
      .catch(() => {
        if (live) setBaselineMaillard(null);
      });
    return () => {
      live = false;
    };
  }, [baselineRoastId]);

  const suggestedChange = planDifferenceSentence(draft.maillard, baselineMaillard);

  const setDraftClearingPlan = (next: PlanDraft) =>
    setDraft(withoutResolvedPlan(next));

  const canLeaveInputs = lotId !== null && draft.machineBatchProfileId !== null;

  const save = async () => {
    const configured = planning.configuredProfile;
    const resolution = planning.resolution;
    if (!lot || !configured || !resolution?.resolvedPlan) return;
    setSaving(true);
    setSaveError(null);
    try {
      const display = draftToPlan(draft, configured);
      const grams = Number.parseInt(plannedGrams, 10);
      const created = await api.createRoast({
        greenLotId: lot.id,
        newLotName: null,
        roasterId: draft.machineId,
        machineBatchProfileId: draft.machineBatchProfileId,
        roastDate: new Date().toISOString().slice(0, 10),
        greenInGrams: Number.isFinite(grams) && grams > 0 ? grams : null,
        curvePhotoUrl: null,
        // The accepted plan is the resolve response VERBATIM plus the fields
        // that were on screen when it was accepted. Unchanged from how quick
        // entry has always written it — an accepted plan is an immutable
        // snapshot and this slice does not touch that.
        plan: {
          resolution,
          display: { ...display, referenceRoastId: draft.referenceRoastId },
          acceptedAt: new Date().toISOString(),
        },
      });
      const roastId = created.roast.id;

      /**
       * The experiment, saved AFTER the roast and after the plan it was built
       * around.
       *
       * That order is the only correct one: the accepted plan is
       * authoritative, the roast is what the experiment points at, and
       * describing a test never re-resolves the plan or edits a resolved value
       * to match the prose.
       */
      if (experiment && experimentReady(experiment))
        await api.createExperiment({
          hypothesis: experiment.hypothesis.trim(),
          baselineRoastId: experiment.baselineRoastId!,
          intendedChange: experiment.intendedChange.trim(),
          roastId,
          conclusionTask: {},
        });

      onDone(roastId);
    } catch (reason) {
      setSaveError(
        reason instanceof Error ? reason.message : "Could not save this plan.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (lotsError) return <AppErrorBoundary error={lotsError} />;

  return (
    <div>
      <button
        type="button"
        onClick={() => void navigate({ to: "/roasts" })}
        className="mb-8 flex w-max cursor-pointer items-center gap-2 bg-transparent text-12 text-muted hover:text-brown-dark"
      >
        <ArrowLeft size={16} aria-hidden />
        Back
      </button>

      <PageHeader
        eyebrow={`${lot?.name ?? "Plan a roast"} · Step ${current + 1} of ${steps.length}`}
        title={label}
      >
        <span className="font-mono text-11 text-muted">
          Batch {context?.nextBatch ?? "··"}
        </span>
      </PageHeader>

      {/* Progress, as rules rather than a bar with a percentage: four steps is
          a number you can see, and a percentage would imply the planner is
          part-way through something. */}
      <div className="mb-9 flex gap-1.5" aria-hidden>
        {steps.map((name, index) => (
          <span
            key={name}
            className={`h-[5px] w-7 ${index <= current ? "bg-brown" : "bg-hair"}`}
          />
        ))}
      </div>

      <MotionSwap
        motionKey={label}
        direction={motionDirection}
        variant="step"
      >
      {label === "First inputs" ? (
        <FirstInputs
          lots={lots}
          lotsLoading={lotsLoading}
          lot={lot}
          onLot={(next) => {
            setLotId(next);
            setDraft((current) => withoutResolvedPlan(current));
          }}
          machines={planning.machines}
          machineProfiles={machineProfiles}
          draft={draft}
          onDraft={setDraftClearingPlan}
          plannedGrams={plannedGrams}
          onPlannedGrams={setPlannedGrams}
          availability={availability}
          machineProfileError={planning.machineProfileError}
          profileLabel={profileLabel}
        />
      ) : null}

      {/* Eyebrow only on the step sections — the step's own title above
          already names it, and two headings reading "Starting approach" tell a
          screen reader there are two things here. */}
      {label === "Starting approach" ? (
        <Section eyebrow="Resolved automatically">
          <p className="mb-6 max-w-[62ch] text-12 leading-[1.5] text-muted">
            Whether this coffee already has a usable basis on{" "}
            {profileLabel(draft.machineBatchProfileId) ?? "this batch profile"} is
            read from the record. You are not asked to declare it.
          </p>
          {/* The panel's body, not its modal frame: the Section around it
              already carries the heading and the rule. */}
          <div className="flex flex-col gap-2.5">
            <PlanBasisBody
              resolution={planning.resolution}
              loading={planning.loading}
              error={planning.error}
              onResolveAction={planning.requestAction}
              startingPoints={planning.startingPoints}
              startingPointsLoading={planning.startingPointsLoading}
              startingPointsError={planning.startingPointsError}
              onBrowseStartingPoints={planning.browseStartingPoints}
              profileLabel={profileLabel}
            />
          </div>
        </Section>
      ) : null}

      {label === "Why this plan" ? (
        <Section eyebrow="Evidence">
          {planning.resolution &&
          planning.resolution.status !== "PLANNING_UNAVAILABLE" ? (
            <WhyThisPlan
              resolution={planning.resolution}
              profile={planning.configuredProfile}
              machineName={machine?.name ?? null}
              profileLabel={profileLabel(draft.machineBatchProfileId)}
              standalone
            />
          ) : (
            <p className="text-12 text-muted">
              {planning.resolution?.planningUnavailableBecause ??
                "There is no resolved plan to explain yet."}
            </p>
          )}
        </Section>
      ) : null}

      {label === CHANGE_STEP && resolution ? (
        <IntentionalChange
          resolution={resolution}
          experiment={experiment}
          onExperimentChange={setExperiment}
          baselineOptions={baselineOptions}
          suggestedChange={suggestedChange}
        />
      ) : null}

      {label === ACCEPT_STEP && resolution ? (
        <AcceptedPlan
          resolution={resolution}
          lotName={lot?.name ?? EMPTY}
          profileLabel={profileLabel(draft.machineBatchProfileId)}
          intendedChange={
            experiment && experimentReady(experiment)
              ? experiment.intendedChange.trim()
              : null
          }
        />
      ) : null}
      </MotionSwap>

      {saveError ? (
        <p role="alert" className="mb-4 font-mono text-12 text-flag">
          {saveError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={() =>
            current === 0
              ? void navigate({ to: "/roasts" })
              : moveToStep(current - 1)
          }
          className="cursor-pointer rule-ink bg-transparent px-4 py-3 text-12 font-bold"
        >
          Back
        </button>
        {current < steps.length - 1 ? (
          <button
            type="button"
            disabled={current === 0 && !canLeaveInputs}
            onClick={() => moveToStep(current + 1)}
            className="flex cursor-pointer items-center gap-2 rule-ink bg-ink px-4 py-3 text-12 font-bold text-paper hover:bg-brown-dark disabled:opacity-40"
          >
            Continue <ArrowRight size={15} aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            // A plan that did not resolve cannot be accepted. There is nothing
            // to preserve with the roast, and accepting an empty one would file
            // a snapshot that says the machine had a plan when it had none.
            disabled={!resolved || saving || planning.loading}
            onClick={() => void save()}
            className="flex cursor-pointer items-center gap-2 rule-ink bg-ink px-4 py-3 text-12 font-bold text-paper hover:bg-brown-dark disabled:opacity-40"
          >
            {saving ? "Saving…" : "Accept & open run sheet"}
            <ArrowRight size={15} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Step one: the coffee, the machine, the exact batch profile, the weight and
 * the goal.
 *
 * The cup goal is the STRUCTURED value the planner takes — one of five — and
 * not a sentence about what you hope to taste. It is an input to
 * `POST /api/plans/resolve`, and a free-text box here would leave the planner
 * with nothing to shift its Maillard, development and ΔBT windows by.
 */
function FirstInputs({
  lots,
  lotsLoading,
  lot,
  onLot,
  machines,
  machineProfiles,
  draft,
  onDraft,
  plannedGrams,
  onPlannedGrams,
  availability,
  machineProfileError,
  profileLabel,
}: {
  lots: readonly GreenLot[];
  lotsLoading: boolean;
  lot: GreenLot | null;
  onLot: (lotId: string) => void;
  machines: readonly { id: string; name: string }[];
  machineProfiles: readonly ProfileOption[];
  draft: PlanDraft;
  onDraft: (next: PlanDraft) => void;
  plannedGrams: string;
  onPlannedGrams: (next: string) => void;
  availability: { available: boolean; message?: string };
  machineProfileError: string | null;
  profileLabel: (id: string | null) => string | null;
}) {
  return (
    <>
      <Section eyebrow="The coffee" title="Green lot">
        {lot ? (
          <div className="flex flex-wrap items-center gap-3.5 rule-hair bg-white p-4">
            <Coffee size={18} aria-hidden className="text-brown" />
            <span className="flex-1">
              <b className="block text-14 font-bold">{lot.name}</b>
              <small className="mt-1 block text-11 text-muted">
                {[lot.origin, lot.process].filter(Boolean).join(" · ") || EMPTY}
                {" · "}
                {/* Measurements as recorded. Unmeasured prints an em dash and
                    never a band — the planner decides what a reading means. */}
                {lot.densityGramsPerLitre == null
                  ? `Density ${EMPTY}`
                  : `Density ${lot.densityGramsPerLitre} g/L`}
                {" · "}
                {lot.moisturePct == null
                  ? `Moisture ${EMPTY}`
                  : `Moisture ${lot.moisturePct}%`}
              </small>
            </span>
            <Badge tone="sage">Selected</Badge>
          </div>
        ) : null}

        <label className="mt-4 grid gap-2 font-mono text-10 tracking-mono uppercase text-muted">
          {lot ? "Change green lot" : "Choose a green lot"}
          <select
            value={lot?.id ?? ""}
            onChange={(event) => onLot(event.target.value)}
            className="rule-hair bg-white px-3 py-3 font-sans text-13 tracking-normal normal-case text-ink outline-none focus:border-brown"
          >
            <option value="" disabled>
              {lotsLoading ? "Loading lots…" : "Select a lot"}
            </option>
            {lots.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section eyebrow="The machine" title="Roaster and batch profile">
        <div className="flex flex-wrap gap-2">
          {machines.map((option) => {
            const on = draft.machineId === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={on}
                // Changing machine drops the profile and every number decided
                // against it. Nothing on screen looks wrong when a stale
                // resolved plan survives, which is exactly why it must not.
                onClick={() => onDraft(selectMachine(draft, option.id))}
                className={`cursor-pointer rule-ink px-3.5 py-2.5 text-11 font-bold whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {option.name}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {machineProfiles.map((option) => {
            const on = draft.machineBatchProfileId === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={on}
                aria-label={`${option.nominalBatchSizeG} g`}
                onClick={() =>
                  onDraft(selectProfile(draft, option.id, machineProfiles))
                }
                className={`cursor-pointer rule-ink px-3.5 py-2.5 font-mono text-11 font-bold whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {option.nominalBatchSizeG} g
              </button>
            );
          })}
        </div>

        {draft.machineBatchProfileId ? (
          <p className="mt-3.5 text-11 text-muted">
            Planning against {profileLabel(draft.machineBatchProfileId)}.
          </p>
        ) : null}

        {availability.available ? null : (
          <p className="mt-3.5 text-11 text-muted">{availability.message}</p>
        )}
        {machineProfileError ? (
          <p className="mt-2 font-mono text-12 text-flag" role="alert">
            {machineProfileError}
          </p>
        ) : null}
      </Section>

      <Section eyebrow="The batch" title="Planned green weight">
        <label className="grid max-w-[240px] gap-2 font-mono text-10 tracking-mono uppercase text-muted">
          Grams
          <input
            value={plannedGrams}
            onChange={(event) => onPlannedGrams(event.target.value)}
            inputMode="numeric"
            placeholder={
              // The profile's nominal size as a hint, not a value. What goes on
              // the scale is a separate fact from which profile this is.
              machineProfiles
                .find((option) => option.id === draft.machineBatchProfileId)
                ?.nominalBatchSizeG.toString() ?? "e.g. 1000"
            }
            className="rule-hair bg-white px-3 py-3 font-mono text-14 tracking-normal text-ink outline-none focus:border-brown"
          />
        </label>
        <p className="mt-2.5 max-w-[52ch] text-11 text-muted">
          Recorded on the roast. The batch profile is chosen above by identity —
          this weight never selects one.
        </p>
      </Section>

      <Section eyebrow="The intent" title="Cup goal">
        <div className="flex flex-wrap gap-2">
          {CUP_GOALS.map((goal) => {
            const on = draft.cupGoal === goal;
            return (
              <button
                key={goal}
                type="button"
                aria-pressed={on}
                onClick={() => onDraft({ ...draft, cupGoal: goal })}
                className={`cursor-pointer rule-ink px-3.5 py-2.5 text-11 font-bold whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {CUP_GOAL_META[goal].label}
              </button>
            );
          })}
        </div>
        <p className="mt-3.5 max-w-[52ch] text-11 text-muted">
          An intent for the cup, not a measurement of the machine. It shifts the
          Maillard, development and ΔBT windows the planner returns.
        </p>
      </Section>

      {lotsLoading ? <RoutePending /> : null}
    </>
  );
}
