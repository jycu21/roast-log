import { useEffect, useId, useState } from "react";
import { useRoastContext } from "../../hooks/use-roast-api";
import { photoRejection } from "../../lib/curve-photo";
import { useModalShell } from "../../../../shared/ui/use-modal-shell";
import { api } from "../../../../shared/api/client";
import type {
  ResolvePlanAction,
  ResolvePlanResponse,
  StartingPointsResponse,
  RoastListRow,
} from "../../../../shared/api/contracts";
import type { MachineBatchProfile } from "../../../../entities/roast/batch-profile";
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
import { selectMachine, type ProfileOption } from "../../lib/machine-selection";
import {
  experimentReady,
  planDifferenceSentence,
  type ExperimentDraft,
} from "../../lib/experiment-prefill";
import {
  machineFromApi,
  profileFromApi,
  profileOptionFromApi,
  type ReadMachine,
} from "../../lib/rest-machine-profile";

/**
 * Quick entry, ported from the design's `addOpen` overlay.
 *
 * Local state on the page that opens it, NOT a route. That is a deliberate
 * reversal of how it was first built: the design opens this over whatever you
 * were doing and throws the draft away on cancel, and there is nothing here
 * worth deep-linking to or restoring after a refresh — unlike the roast and
 * cupping sheets, which are routes precisely because there is.
 *
 * The locked decision it implements: a roast is logged with a bean and a photo
 * of the curve, mid-roast, standing at the machine. Every measurable number
 * waits for the edit form. So this asks for the two things you have in your
 * hands and nothing else — no roaster, no weights, no date picker. That is
 * also exactly what the design draws.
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
  useModalShell(onDismiss);
  const titleId = useId();

  const { data } = useRoastContext();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const [bean, setBean] = useState("");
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

  // The plan is a second STEP of the same overlay, not a route: the design
  // draws one dialog that swaps its body, and the draft has to survive the
  // move without a round trip.
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  const [runSheetOpen, setRunSheetOpen] = useState(false);
  const [machines, setMachines] = useState<ReadMachine[]>([]);
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);
  const [chosenProfile, setChosenProfile] =
    useState<MachineBatchProfile | null>(null);
  const [machineReadError, setMachineReadError] = useState<string | null>(null);
  const [profileReadError, setProfileReadError] = useState<string | null>(null);
  // OFF by default, and null rather than an empty draft: quick entry's normal
  // path must stay exactly as it was for a roast nobody is testing anything on.
  const [experiment, setExperiment] = useState<ExperimentDraft | null>(null);
  const [baselineOptions, setBaselineOptions] = useState<RoastListRow[]>([]);
  const [baselineMaillard, setBaselineMaillard] = useState<string | null>(null);
  // Set once the roast itself is saved, so a failed artifact or experiment can
  // be retried without logging the roast twice.
  const [savedRoastId, setSavedRoastId] = useState<string | null>(null);
  const [photoAttached, setPhotoAttached] = useState(false);
  const [planResolution, setPlanResolution] =
    useState<ResolvePlanResponse | null>(null);
  const [planResolutionError, setPlanResolutionError] = useState<string | null>(null);
  const [planResolutionLoading, setPlanResolutionLoading] = useState(false);
  const [planAction, setPlanAction] = useState<{
    profileId: string;
    greenLotId: string;
    cupGoal: PlanDraft["cupGoal"];
    action: ResolvePlanAction;
  }>();
  /**
   * The candidate list, fetched ONLY once the operator opens the picker.
   *
   * It is a separate read from plan resolution on purpose: it is current state,
   * it is not part of the decision, and it is not stored with the accepted
   * plan. Resolving a plan must not pay for a list nobody asked to see.
   */
  const [browsingStartingPoints, setBrowsingStartingPoints] = useState(false);
  const [startingPoints, setStartingPoints] =
    useState<StartingPointsResponse | null>(null);
  const [startingPointsLoading, setStartingPointsLoading] = useState(false);
  const [startingPointsError, setStartingPointsError] = useState<string | null>(null);

  // Planning is requested by PROFILE IDENTITY, never by batch size. Two
  // machines may both have a profile at 600 g, and 598 g on the scale is not a
  // profile at all. Skipped until the roaster has chosen one.
  //
  // A machine with no authored profile still
  // appears — it can log roasts, it just cannot plan, and the plan step says
  // which of those two situations the roaster is looking at.
  const planOpen = plan !== null;
  const machineId = plan?.machineId ?? null;
  const profileId = plan?.machineBatchProfileId ?? null;

  useEffect(() => {
    if (!planOpen) return;
    let current = true;
    setMachineReadError(null);

    void api
      .machines()
      .then((read) => {
        if (!current) return;
        const active = read.filter((machine) => machine.active);
        setMachines(active.map(machineFromApi));

        // Last use may preselect the machine. A batch profile is never inferred
        // or preselected: its identity still requires an explicit click.
        const lastUsed = active
          .filter((machine) => machine.lastUsedAt !== null)
          .sort((a, b) => (a.lastUsedAt ?? "").localeCompare(b.lastUsedAt ?? ""))
          .at(-1);
        if (lastUsed)
          setPlan((draft) =>
            draft && draft.machineId === null
              ? selectMachine(draft, lastUsed.id)
              : draft,
          );
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setMachines([]);
        setMachineReadError(
          `Could not load machines from REST. ${reason instanceof Error ? reason.message : "Unknown error."}`,
        );
      });

    return () => {
      current = false;
    };
  }, [planOpen]);

  useEffect(() => {
    setProfiles([]);
    setProfileReadError(null);
    if (machineId === null) return;
    let current = true;

    void api
      .profilesFor(machineId)
      .then((read) => {
        if (current) setProfiles(read.map(profileOptionFromApi));
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setProfiles([]);
        setProfileReadError(
          `Could not load batch profiles from REST. ${reason instanceof Error ? reason.message : "Unknown error."}`,
        );
      });

    return () => {
      current = false;
    };
  }, [machineId]);

  useEffect(() => {
    setChosenProfile(null);
    if (profileId === null) return;
    let current = true;

    void api
      .profile(profileId)
      .then((read) => {
        if (!current) return;
        const profile = profileFromApi(read);
        if (profile.machineId !== machineId)
          throw new Error(
            `profile ${profile.id} does not belong to machine ${machineId}`,
          );
        setChosenProfile(profile);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setChosenProfile(null);
        setProfileReadError(
          `Could not load the selected batch profile from REST. ${reason instanceof Error ? reason.message : "Unknown error."}`,
        );
      });

    return () => {
      current = false;
    };
  }, [machineId, profileId]);

  useEffect(() => {
    setPlanAction((current) =>
      current?.profileId === profileId &&
      current.greenLotId === matched?.id &&
      current.cupGoal === plan?.cupGoal
        ? current
        : undefined,
    );
  }, [matched?.id, plan?.cupGoal, profileId]);

  useEffect(() => {
    // The VALUES clear immediately — a plan resolved against 600 g must never
    // sit on screen under a 1000 g heading. The LOADING FLAG does not, and that
    // distinction is what stops the screen flickering.
    //
    // Selecting a profile runs this effect twice: once when the id changes, and
    // again when `api.profile` returns the full profile it waits on. Setting
    // loading false on the first pass left a window where nothing was loading,
    // erroring or resolved — so the whole "where this plan comes from" section
    // unmounted and the dialog collapsed, then grew back a frame later.
    setPlanResolution(null);
    setPlanResolutionError(null);
    // Nothing the operator merely LOOKED AT survives a change of profile, lot
    // or cup goal. A candidate list left standing across that change would be
    // answers to a question nobody is asking any more.
    setBrowsingStartingPoints(false);
    setStartingPoints(null);
    setStartingPointsError(null);
    setPlan((draft) => draft ? withoutResolvedPlan(draft) : draft);

    const willResolve =
      planOpen && profileId !== null && matchedLotId !== null;
    setPlanResolutionLoading(willResolve);

    if (!planOpen || profileId === null) return;
    if (matchedLotId === null) {
      setPlanResolutionError(
        "Automatic planning needs a saved green lot. Save this new lot first, or skip the plan.",
      );
      return;
    }
    // Still waiting on the full profile. Loading stays true across the gap so
    // the section holds its place rather than vanishing and returning.
    if (chosenProfile?.id !== profileId) return;

    let current = true;
    const applicableAction =
      planAction?.profileId === profileId &&
      planAction.greenLotId === matchedLotId &&
      planAction.cupGoal === (plan?.cupGoal ?? "OMNI")
        ? planAction.action
        : undefined;
    void api.resolvePlan({
      machineBatchProfileId: profileId,
      greenLotId: matchedLotId,
      cupGoal: plan?.cupGoal ?? "OMNI",
      ...(applicableAction ? { action: applicableAction } : {}),
    }).then((resolved) => {
      if (!current) return;
      setPlanResolution(resolved);
      setPlan((draft) =>
        draft?.machineBatchProfileId === resolved.machineBatchProfileId &&
        draft.cupGoal === resolved.cupGoal
          ? withResolvedPlan(draft, resolved)
          : draft,
      );
    }).catch((reason: unknown) => {
      if (!current) return;
      setPlanResolutionError(
        `Could not resolve this plan from REST. ${reason instanceof Error ? reason.message : "Unknown error."}`,
      );
    }).finally(() => {
      if (current) setPlanResolutionLoading(false);
    });

    return () => {
      current = false;
    };
  }, [chosenProfile?.id, matchedLotId, plan?.cupGoal, planAction, planOpen, profileId]);

  useEffect(() => {
    if (!browsingStartingPoints || profileId === null || matchedLotId === null)
      return;
    let current = true;
    setStartingPointsLoading(true);
    setStartingPointsError(null);
    void api
      .startingPoints({ machineBatchProfileId: profileId, greenLotId: matchedLotId })
      .then((found) => {
        if (current) setStartingPoints(found);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setStartingPointsError(
          `Could not load previous roasts. ${reason instanceof Error ? reason.message : "Unknown error."}`,
        );
      })
      .finally(() => {
        if (current) setStartingPointsLoading(false);
      });
    return () => {
      current = false;
    };
  }, [browsingStartingPoints, matchedLotId, profileId]);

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
    // A plan's numbers all belong to a batch profile. Saving one without it
    // would store figures with nothing to say where they came from.
    const planToSave =
      attach && chosenProfile && planResolution?.resolvedPlan ? attach : null;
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
            roasterId: planToSave?.machineId ?? null,
            machineBatchProfileId: planToSave?.machineBatchProfileId ?? null,
            roastDate: new Date().toISOString().slice(0, 10),
            greenInGrams: null,
            // The curve is an ARTIFACT, uploaded below once the roast exists.
            // The legacy URL field stays null for anything logged from here.
            curvePhotoUrl: null,
            plan:
              display && planToSave && planResolution
                ? {
                    resolution: planResolution,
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
  const chosenMachine = machines.find((machine) => machine.id === plan?.machineId);
  const runSheet =
    plan && runSheetOpen && chosenProfile && chosenMachine && planResolution?.resolvedPlan
      ? buildRunSheet({
          machine: chosenMachine,
          sequence: planResolution.resolvedPlan.resolvedSequence,
          cues: planResolution.resolvedPlan.resolvedCues,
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
      className="fixed inset-0 z-50 flex items-stretch justify-center overflow-y-auto bg-paper p-0 sm:items-center sm:bg-[rgba(17,17,16,0.55)] sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss();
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
            : "gap-5.5 p-6 sm:max-w-[560px] sm:p-8.5"
        }`}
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
            machines={machines}
            profiles={profiles}
            configuredProfile={chosenProfile}
            draft={plan}
            onChange={setPlan}
            lotName={matched?.name ?? (typed || "Untitled lot")}
            resolution={planResolution}
            resolutionLoading={planResolutionLoading}
            resolutionError={planResolutionError}
            onResolveAction={(action) => {
              if (profileId && matched)
                setPlanAction({
                  profileId,
                  greenLotId: matched.id,
                  cupGoal: plan.cupGoal,
                  action,
                });
            }}
            startingPoints={startingPoints}
            startingPointsLoading={startingPointsLoading}
            startingPointsError={startingPointsError}
            onBrowseStartingPoints={setBrowsingStartingPoints}
            machineProfileError={machineReadError ?? profileReadError}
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
            onClick={onDismiss}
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
            onClick={() => setPlan(newPlanDraft())}
            disabled={saving}
            className="cursor-pointer bg-ink px-6 py-3.25 text-11 font-semibold tracking-label-md uppercase text-paper disabled:opacity-40"
          >
            Plan the roast →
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
