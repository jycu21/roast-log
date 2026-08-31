import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRoastContext } from "../../hooks/use-roast-api";
import { usePlanResolution } from "../../hooks/use-plan-resolution";
import { photoRejection } from "../../lib/curve-photo";
import { useModalShell } from "../../../../shared/ui/use-modal-shell";
import { api } from "../../../../shared/api/client";
import type {
  MachineBatchProfileSummary,
  ResolvePlanResponse,
  RoastListRow,
} from "../../../../shared/api/contracts";
import { PlanStep } from "./plan-step";
import { RunSheetView } from "../run-sheet/run-sheet";
import { buildRunSheet } from "../../lib/run-sheet";
import { resolvePlan } from "../../lib/roast-plan";
import {
  draftToPlan,
  newPlanDraft,
  withoutResolvedPlan,
  withResolvedPlan,
  type PlanDraft,
} from "../../lib/plan-draft";
import { selectMachine } from "../../lib/machine-selection";
import {
  experimentReady,
  planDifferenceSentence,
  type ExperimentDraft,
} from "../../lib/experiment-prefill";
import { usePrefersReducedMotion } from "../../../../shared/ui/use-prefers-reduced-motion";

/**
 * Quick entry, ported from the design's `addOpen` overlay.
 *
 * Local state on the page that opens it, NOT a route. That is a deliberate
 * reversal of how it was first built: the design opens this over whatever you
 * were doing and throws the draft away on cancel, and there is nothing here
 * worth deep-linking to or restoring after a refresh — unlike the roast and
 * cupping sheets, which are routes precisely because there is.
 *
 * The fast path captures only facts already in hand: coffee, exact machine and
 * batch profile when known, actual green weight when known, and an optional
 * artifact. Everything remains optional except the coffee identity, so an
 * interrupted roast can still be saved honestly as a draft.
 *
 * Typing a bean that matches no lot creates the lot too: the server does it and
 * returns the new lot in the payload, so the client never has to guess.
 */
export function QuickEntry({
  onDismiss,
  onLogged,
}: {
  onDismiss: () => void;
  /** Called after the roast is really saved. Cancel does not call it. */
  /**
   * Called once the roast is really saved. `roastId` is null only if the
   * mutation returned nothing.
   */
  onLogged?: (roastId: string | null) => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const dismiss = useCallback(() => {
    if (closing) return;
    setClosing(true);
    closeTimer.current = window.setTimeout(onDismiss, reducedMotion ? 0 : 160);
  }, [closing, onDismiss, reducedMotion]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  useModalShell(dismiss);
  const titleId = useId();

  const { data } = useRoastContext();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const [bean, setBean] = useState("");
  const [entryMachineId, setEntryMachineId] = useState<string | null>(null);
  const [entryProfileId, setEntryProfileId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<MachineBatchProfileSummary[]>([]);
  const [entryProfilesError, setEntryProfilesError] = useState(false);
  const [greenWeight, setGreenWeight] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const lots = data?.lots ?? [];
  const typed = bean.trim();
  const matched = lots.find(
    (lot) => lot.name.toLowerCase() === typed.toLowerCase(),
  );
  const matchedLotId = matched?.id ?? null;

  // The design's `lotOptions`: everything when the box is empty, otherwise a
  // match across bean, origin and process — so "washed" or "ethiopia" finds a
  // lot whose name you have half-forgotten. Capped at 8; the list scrolls at
  // 168px, which is five rows, so eight is one short scroll and no more.
  const query = typed.toLowerCase();
  const lotOptions = lots
    .filter((lot) =>
      query
        ? `${lot.name} ${lot.origin ?? ""} ${lot.process ?? ""}`
            .toLowerCase()
            .includes(query)
        : true,
    )
    .slice()
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    )
    .slice(0, 8);

  const isNewLot = typed !== "" && matched === undefined;

  useEffect(() => {
    setEntryProfileId(null);
    setProfiles([]);
    setEntryProfilesError(false);
    if (!entryMachineId) return;
    let current = true;
    void api
      .profilesFor(entryMachineId)
      .then((rows) => {
        if (current) setProfiles(rows);
      })
      .catch(() => {
        if (current) {
          setProfiles([]);
          setEntryProfilesError(true);
        }
      });
    return () => {
      current = false;
    };
  }, [entryMachineId]);

  // The plan is a second STEP of the same overlay, not a route: the design
  // draws one dialog that swaps its body, and the draft has to survive the
  // move without a round trip.
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  const [runSheetOpen, setRunSheetOpen] = useState(false);
  // OFF by default, and null rather than an empty draft: quick entry's normal
  // path must stay exactly as it was for a roast nobody is testing anything on.
  const [experiment, setExperiment] = useState<ExperimentDraft | null>(null);
  const [baselineOptions, setBaselineOptions] = useState<RoastListRow[]>([]);
  const [baselineMaillard, setBaselineMaillard] = useState<string | null>(null);
  // Set once the roast itself is saved, so a failed artifact or experiment can
  // be retried without logging the roast twice.
  const [savedRoastId, setSavedRoastId] = useState<string | null>(null);
  const [photoAttached, setPhotoAttached] = useState(false);

  const planOpen = plan !== null;
  const machineId = plan?.machineId ?? null;
  const profileId = plan?.machineBatchProfileId ?? null;

  /**
   * ONE planner, asked the same way from both surfaces.
   *
   * Planning is requested by PROFILE IDENTITY, never by batch size. Two
   * machines may both have a profile at 600 g, and 598 g on the scale is not a
   * profile at all.
   */
  const planning = usePlanResolution({
    enabled: planOpen,
    machineId,
    profileId,
    greenLotId: matchedLotId,
    cupGoal: plan?.cupGoal ?? "OMNI",
    noLotMessage:
      "Automatic planning needs a saved green lot. Save this new lot first, or skip the plan.",
    onMachinesLoaded: useCallback((lastUsedMachineId: string | null) => {
      if (!lastUsedMachineId) return;
      setPlan((draft) =>
        draft && draft.machineId === null
          ? selectMachine(draft, lastUsedMachineId)
          : draft,
      );
    }, []),
    onResolved: useCallback((resolved: ResolvePlanResponse) => {
      setPlan((draft) =>
        draft?.machineBatchProfileId === resolved.machineBatchProfileId &&
        draft.cupGoal === resolved.cupGoal
          ? withResolvedPlan(draft, resolved)
          : draft,
      );
    }, []),
  });
  const chosenProfile = planning.configuredProfile;

  // The values a resolve is about to replace must not sit on screen under the
  // new heading while the request is in flight.
  useEffect(() => {
    setPlan((draft) => (draft ? withoutResolvedPlan(draft) : draft));
  }, [matchedLotId, plan?.cupGoal, profileId]);

  /**
   * The roasts a baseline can be chosen FROM — real records, never typed ids.
   *
   * This lot's own batches first, because "the same coffee, roasted
   * differently" is what an experiment is almost always against. If the lot is
   * new, the most recent roasts are still real records worth testing against.
   */
  // Extracted so the dependency list is two plain values a linter can check.
  // An expression in the array is one nobody can statically compare.
  const experimentOpen = experiment !== null;
  const matchedLotSlug = matched?.slug ?? null;
  useEffect(() => {
    if (!experimentOpen) return;
    let current = true;
    void api
      .roasts(
        matchedLotSlug
          ? { filter: { lotSlugs: [matchedLotSlug] }, first: 8 }
          : { first: 8 },
      )
      .then((read) => {
        if (!current) return;
        setBaselineOptions(read.rows);
      })
      .catch(() => {
        if (current) setBaselineOptions([]);
      });
    return () => {
      current = false;
    };
  }, [experimentOpen, matchedLotSlug]);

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
    let current = true;
    void api
      .roast(baselineRoastId)
      .then((read) => {
        if (current) setBaselineMaillard(read.plan?.maillard.display ?? null);
      })
      .catch(() => {
        if (current) setBaselineMaillard(null);
      });
    return () => {
      current = false;
    };
  }, [baselineRoastId]);

  const suggestedChange = planDifferenceSentence(plan?.maillard, baselineMaillard);

  const attach = (file: File | undefined) => {
    if (!file) return;
    const rejection = photoRejection(file);
    setPhotoError(rejection);
    setPhoto(rejection ? null : file);
  };

  /**
   * The experiment, saved AFTER the roast and after the plan it was built
   * around.
   *
   * That order is the only correct one: the accepted plan is authoritative, the
   * roast is what the experiment points at, and describing a test never
   * re-resolves the plan or edits a resolved value to match the prose.
   *
   * Deferring the conclusion is part of saying "I am testing this" — an
   * experiment is the one thing that always owes an answer later.
   */
  const saveExperiment = async (roastId: string): Promise<void> => {
    if (!experiment || !experimentReady(experiment)) return;
    await api.createExperiment({
      hypothesis: experiment.hypothesis.trim(),
      baselineRoastId: experiment.baselineRoastId!,
      intendedChange: experiment.intendedChange.trim(),
      roastId,
      conclusionTask: {},
    });
  };

  const submit = async (attach: PlanDraft | null = null) => {
    const actualGreenWeight = greenWeight.trim() === "" ? null : Number(greenWeight);
    if (
      actualGreenWeight !== null &&
      (!Number.isFinite(actualGreenWeight) || actualGreenWeight <= 0)
    ) {
      setError(new Error("Actual green weight must be greater than zero."));
      return;
    }
    // A plan's numbers all belong to a batch profile. Saving one without it
    // would store figures with nothing to say where they came from.
    const planToSave =
      attach && chosenProfile && planning.resolution?.resolvedPlan ? attach : null;
    setSaving(true);
    setError(null);
    try {
      const display =
        planToSave && chosenProfile ? draftToPlan(planToSave, chosenProfile) : null;

      // Already logged, and only the experiment failed. Retrying must not log
      // the same roast a second time.
      const roastId =
        savedRoastId ??
        (
          await api.createRoast({
            greenLotId: matched?.id ?? null,
            newLotName: matched ? null : typed || "Untitled lot",
            roasterId: planToSave?.machineId ?? entryMachineId,
            machineBatchProfileId: planToSave?.machineBatchProfileId ?? entryProfileId,
            roastDate: new Date().toISOString().slice(0, 10),
            greenInGrams:
              actualGreenWeight === null ? null : Math.round(actualGreenWeight),
            // The curve is an ARTIFACT, uploaded below once the roast exists.
            // The legacy URL field stays null for anything logged from here.
            curvePhotoUrl: null,
            plan:
              display && planToSave && planning.resolution
                ? {
                    resolution: planning.resolution,
                    display: {
                      ...display,
                      referenceRoastId: planToSave.referenceRoastId,
                    },
                    acceptedAt: new Date().toISOString(),
                  }
                : null,
          })
        ).roast.id;
      setSavedRoastId(roastId);

      // Real bytes, after the roast they belong to. A failure here leaves the
      // roast saved and says so, rather than pretending the photo was stored.
      if (photo && !photoAttached) {
        await api.attach(roastId, photo, { kind: "CURVE_SCREENSHOT" });
        setPhotoAttached(true);
      }

      await saveExperiment(roastId);
      onLogged?.(roastId);
      onDismiss();
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error("Roast creation failed."));
    } finally {
      setSaving(false);
    }
  };

  // Built from the DRAFT, so the sheet reflects what is on screen rather than
  // anything saved — the whole point is to read it before the roast exists.
  const chosenMachine = planning.machines.find(
    (machine) => machine.id === plan?.machineId,
  );
  const runSheet =
    plan && runSheetOpen && chosenProfile && chosenMachine && planning.resolution?.resolvedPlan
      ? buildRunSheet({
          machine: chosenMachine,
          sequence: planning.resolution.resolvedPlan.resolvedSequence,
          cues: planning.resolution.resolvedPlan.resolvedCues,
          plan: resolvePlan(draftToPlan(plan, chosenProfile), chosenProfile)!,
          lotName: matched?.name ?? (typed || "Untitled lot"),
          reference: null,
        })
      : null;

  return (
    <div
      // Full page below `sm`, centred card above it — the same rule the Modal
      // shell follows. Quick entry does not use that shell because it is opened
      // from state rather than a route (a settled decision), so the behaviour
      // is repeated here rather than shared.
      className={`fixed inset-0 z-50 flex items-stretch justify-center overflow-y-auto bg-paper p-0 sm:items-center sm:bg-[rgba(17,17,16,0.55)] sm:p-4 ${
        closing ? "quick-entry-backdrop-out" : "quick-entry-backdrop-in"
      }`}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        // The plan step needs the extra width to keep its four actions on one row;
        // the bean step stays at the design's 560.
        className={`flex min-h-full w-full flex-col bg-paper sm:min-h-0 sm:rule-heavy ${
          plan
            ? // Capped to the viewport with room to breathe, and the body
              // scrolls inside it. Unpadded because the plan step draws its own
              // full-bleed rules.
              "sm:max-h-[88vh] sm:max-w-[760px] gap-0 p-0 sm:overflow-hidden"
            : "gap-5.5 p-6 sm:max-w-[680px] sm:p-8.5"
        } ${closing ? "quick-entry-sheet-out" : "quick-entry-sheet-in"}`}
      >
        <div
          className={`flex items-baseline justify-between ${
            plan ? "rule-b-heavy px-6 pt-5 pb-4 sm:px-8" : ""
          }`}
        >
          <span id={titleId} className="text-32 font-bold tracking-heading">
            {plan ? (
              <>
                Plan the <span className="font-light">roast</span>
              </>
            ) : (
              <>
                Quick <span className="font-light">entry</span>
              </>
            )}
          </span>
          <span className="bg-surface px-2 py-1 text-11 font-semibold tracking-label-lg uppercase">
            Batch {data?.nextBatch ?? "··"}
          </span>
        </div>

        {plan ? (
          <PlanStep
            machines={planning.machines}
            profiles={planning.profiles}
            configuredProfile={chosenProfile}
            draft={plan}
            onChange={setPlan}
            lotName={matched?.name ?? (typed || "Untitled lot")}
            resolution={planning.resolution}
            resolutionLoading={planning.loading}
            resolutionError={planning.error}
            onResolveAction={planning.requestAction}
            startingPoints={planning.startingPoints}
            startingPointsLoading={planning.startingPointsLoading}
            startingPointsError={planning.startingPointsError}
            onBrowseStartingPoints={planning.browseStartingPoints}
            machineProfileError={planning.machineProfileError}
            experiment={experiment}
            onExperimentChange={setExperiment}
            baselineOptions={baselineOptions}
            suggestedChange={suggestedChange}
            onBack={() => setPlan(null)}
            onSkip={() => void submit(null)}
            onSave={() => void submit(plan)}
            onRunSheet={() => setRunSheetOpen(true)}
            saving={saving}
            error={
              error
                ? savedRoastId
                  ? `The roast was saved. The rest was not: ${error.message} Try again.`
                  : error.message
                : null
            }
          />
        ) : (
          <>
        <div className="flex flex-col gap-2.5">
          <label
            htmlFor={`${titleId}-bean`}
            className="text-9 font-semibold tracking-caps-md uppercase text-muted"
          >
            Bean / lot — pick or type a new one
          </label>
          <input
            id={`${titleId}-bean`}
            value={bean}
            onChange={(event) => setBean(event.target.value)}
            placeholder="Search your green lots…"
            autoFocus
            className="rule-b-ink bg-transparent py-2.5 text-20 outline-none"
          />

          {lotOptions.length > 0 ? (
            <div className="max-h-[168px] overflow-y-auto rule-soft">
              {lotOptions.map((lot) => (
                <button
                  key={lot.id}
                  type="button"
                  onClick={() => setBean(lot.name)}
                  className={`grid w-full cursor-pointer grid-cols-[1fr_auto] items-baseline gap-3 rule-b-hair px-3 py-2.5 text-left hover:bg-surface ${
                    typed === lot.name ? "bg-surface" : "bg-transparent"
                  }`}
                >
                  <span className="text-14 font-semibold">{lot.name}</span>
                  <span className="text-10 font-semibold tracking-label uppercase text-muted">
                    {lot.origin ?? "—"} · {lot.process ?? "—"}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {isNewLot ? (
            <span className="font-mono text-11 text-brown">
              New lot — add its origin and process later in Green lots.
            </span>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="font-mono text-9 font-bold tracking-label uppercase text-muted">
              Roaster
            </span>
            <select
              aria-label="Roaster"
              value={entryMachineId ?? ""}
              onChange={(event) => setEntryMachineId(event.target.value || null)}
              className="h-11 rule-hair bg-white px-3 text-13"
            >
              <option value="">Unknown / choose later</option>
              {(data?.machines ?? []).filter((machine) => machine.active).map((machine) => (
                <option key={machine.id} value={machine.id}>{machine.name}</option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5">
            <span className="font-mono text-9 font-bold tracking-label uppercase text-muted">
              Batch profile
            </span>
            <select
              aria-label="Batch profile"
              value={entryProfileId ?? ""}
              onChange={(event) => setEntryProfileId(event.target.value || null)}
              disabled={!entryMachineId || profiles.length === 0}
              className="h-11 rule-hair bg-white px-3 text-13 disabled:text-dim"
            >
              <option value="">
                {!entryMachineId
                  ? "Choose a roaster first"
                  : entryProfilesError
                    ? "Profiles could not be loaded"
                  : profiles.length === 0
                    ? "No profiles configured"
                    : "Choose exact profile"}
              </option>
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.nominalBatchSizeG} g · revision {profile.revision}
                </option>
              ))}
            </select>
            {entryProfilesError ? (
              <span className="font-mono text-9 text-status-resting">
                Batch profiles are temporarily unavailable. The draft can still be saved.
              </span>
            ) : null}
          </label>
        </div>

        <label className="grid gap-1.5">
          <span className="font-mono text-9 font-bold tracking-label uppercase text-muted">
            Actual green weight · g
          </span>
          <input
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={greenWeight}
            onChange={(event) => setGreenWeight(event.target.value)}
            placeholder="Unknown"
            aria-label="Actual green weight"
            className="h-11 rule-hair bg-white px-3 font-mono text-13"
          />
        </label>

        {/* The design draws this as a static panel. It is the one thing on the
            form that has to actually work, so it is a label over a file input
            that also accepts a drop — same box, same two lines, until a photo
            is on it. */}
        <label
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            attach(event.dataTransfer.files[0]);
          }}
          className={`flex cursor-pointer flex-col gap-1.5 rule-dashed-ink p-7.5 text-center ${
            dragging ? "bg-surface" : "bg-transparent"
          }`}
        >
          <input
            type="file"
            accept="image/*"
            onChange={(event) => attach(event.target.files?.[0])}
            className="sr-only"
          />
          <span className="text-13 font-semibold">
            {photo ? photo.name : "Drop roast-curve photo"}
          </span>
          <span className="text-12 font-normal text-muted">
            {photoError ??
              (photo
                ? "Attached. Click to replace it."
                : "Everything else can wait until cupping.")}
          </span>
        </label>

        {error ? (
          <p className="font-mono text-12 text-status-resting">
            {error.message}
          </p>
        ) : null}
          </>
        )}

        {plan ? null : (
        <div className="flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            onClick={dismiss}
            className="cursor-pointer rule-ink bg-transparent px-5 py-3.25 text-11 font-semibold tracking-label-md uppercase"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="cursor-pointer rule-ink bg-transparent px-5 py-3.25 text-11 font-semibold tracking-label-md uppercase disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save draft"}
          </button>
          {/* The third action. Planning is optional, so this sits BESIDE Save
              draft rather than replacing it. */}
          <button
            type="button"
            onClick={() =>
              setPlan({
                ...newPlanDraft(entryMachineId),
                machineBatchProfileId: entryProfileId,
              })
            }
            disabled={saving}
            className="cursor-pointer bg-ink px-6 py-3.25 text-11 font-semibold tracking-label-md uppercase text-paper disabled:opacity-40"
          >
            Plan this roast →
          </button>
        </div>
        )}
      </form>
      {runSheet ? (
        <RunSheetView
          sheet={runSheet}
          onDismiss={() => setRunSheetOpen(false)}
        />
      ) : null}
    </div>
  );
}
