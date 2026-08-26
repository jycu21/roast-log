import { useEffect, useId, useState } from "react";
import { useMutation, useQuery } from "@apollo/client/react";
import {
  RoastEntryOptionsQuery,
  SaveRoastPlanMutation,
  type LogRoastData,
} from "../../graphql/roasts.graphql";
import { useLogRoast } from "../../hooks/use-log-roast";
import { photoRejection, uploadCurvePhoto } from "../../lib/curve-photo";
import { useModalShell } from "../../../../shared/ui/use-modal-shell";
import { onSaved } from "../../../../shared/lib/on-saved";
import { api } from "../../../../shared/api/client";
import type {
  ResolvePlanAction,
  ResolvePlanResponse,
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

  const { data } = useQuery(RoastEntryOptionsQuery);
  const [logRoast, { loading: saving, error }] = useLogRoast();

  const [bean, setBean] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const lots = data?.greenLots ?? [];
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
  const [savePlan] = useMutation(SaveRoastPlanMutation);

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
    setPlanResolution(null);
    setPlanResolutionError(null);
    setPlanResolutionLoading(false);
    setPlan((draft) => draft ? withoutResolvedPlan(draft) : draft);

    if (!planOpen || profileId === null || chosenProfile?.id !== profileId) return;
    if (matchedLotId === null) {
      setPlanResolutionError(
        "Automatic planning needs a saved green lot. Save this new lot first, or skip the plan.",
      );
      return;
    }

    let current = true;
    setPlanResolutionLoading(true);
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

  const attach = (file: File | undefined) => {
    if (!file) return;
    const rejection = photoRejection(file);
    setPhotoError(rejection);
    setPhoto(rejection ? null : file);
  };

  const submit = async (attach: PlanDraft | null = null) => {
    // A plan's numbers all belong to a batch profile. Saving one without it
    // would store figures with nothing to say where they came from.
    const planToSave =
      attach && chosenProfile && planResolution?.resolvedPlan ? attach : null;
    // Uploading before the mutation, not after: `curvePhotoUrl` is part of the
    // roast, and a save that succeeds without its photo is the one failure
    // this screen cannot afford.
    const curvePhotoUrl = photo ? await uploadCurvePhoto(photo) : null;

    onSaved(
      logRoast({
        variables: {
          input: {
            greenLotId: matched?.id ?? null,
            // The design lets you save with the box empty and files it under
            // "Untitled lot" — the point being that a roast you have not named
            // is still a roast that happened. Renaming it is one field in the
            // edit form.
            newLotName: matched ? null : typed || "Untitled lot",
            roasterId: planToSave?.machineId ?? null,
            machineBatchProfileId:
              planToSave?.machineBatchProfileId ?? null,
            roastDate: new Date().toISOString().slice(0, 10),
            greenInGrams: null,
            curvePhotoUrl,
          },
        },
        // The cast is load-bearing and narrow. The codegen client preset strips
        // __typename from result types, but Apollo needs it at runtime to
        // normalise an optimistic write — without it `cache.identify` returns
        // undefined and the update callback silently does nothing. So the
        // object carries __typename and is asserted back to the generated
        // shape.
        optimisticResponse: {
          logRoast: {
            __typename: "LogRoastPayload",
            roast: {
              __typename: "Roast",
              id: `optimistic-${Date.now()}`,
              batch: "··",
              roastDate: new Date().toISOString().slice(0, 10),
              status: "DRAFT",
              greenLot: {
                __typename: "GreenLot",
                id: matched?.id ?? `optimistic-lot-${typed}`,
                name: matched?.name ?? typed,
                slug: matched?.slug ?? typed.toLowerCase(),
                origin: matched?.origin ?? null,
                process: matched?.process ?? null,
                processSlug: null,
              },
              roaster: null,
              greenInGrams: null,
              roastedOutGrams: null,
              firstCrackSeconds: null,
              dropSeconds: null,
              machineBatchProfileId:
                planToSave?.machineBatchProfileId ?? null,
              dryEndSeconds: null,
              dryEndTempC: null,
              turningPointSeconds: null,
              turningPointTempC: null,
              chargeTempC: null,
              firstCrackTempC: null,
              dropTempC: null,
              weightLossPct: null,
              developmentSeconds: null,
              totalSeconds: null,
              dtrPct: null,
              deltaBtC: null,
              // A roast logged mid-roast has no plan, has not stalled, has not
              // been cupped and is nobody's reference yet. All four are the
              // server's to change later; none is a guess.
              plan: null,
              execution: "CLEAN",
              cuppingVerdict: "NOT_YET_CUPPED",
              isReference: false,
              advisor: null,
              curvePhotoUrl,
              notes: null,
              tastingNotes: [],
              cupping: null,
            },
            // The lot's remaining weight is NOT predicted here. The server owns
            // it, and guessing would flash a wrong number before correcting
            // itself — see §7.
            greenLot: {
              __typename: "GreenLot",
              id: matched?.id ?? `optimistic-lot-${typed}`,
              remainingGrams: matched?.remainingGrams ?? 0,
              stats: {
                __typename: "GreenLotStats",
                roastCount: 0,
                scoredCount: 0,
                averageScore: null,
                bestScore: null,
                bestBatch: null,
                spread: null,
                lastRoastedAt: null,
              },
            },
            roaster: null,
            removedWorkItemId: null,
            createdWorkItem: null,
          },
        } as LogRoastData,
      }),
      (result) => {
        const saved = result?.data?.logRoast.roast;
        // The plan can only be written once the roast has an id, so this is a
        // second round trip rather than part of logRoast. Failing here must not
        // lose the roast — it is already saved — so the plan write is awaited
        // separately and the overlay closes either way.
        if (planToSave && chosenProfile && saved) {
          onSaved(
            savePlan({
              variables: {
                input: {
                  roastId: saved.id,
                  ...draftToPlan(planToSave, chosenProfile),
                  referenceRoastId: planToSave.referenceRoastId,
                },
              },
            }),
            () => undefined,
          );
        }
        onLogged?.(saved?.id ?? null);
        onDismiss();
      },
    );
  };

  // Built from the DRAFT, so the sheet reflects what is on screen rather than
  // anything saved — the whole point is to read it before the roast exists.
  const chosenMachine = machines.find((machine) => machine.id === plan?.machineId);
  const runSheet =
    plan && runSheetOpen && chosenProfile && chosenMachine && planResolution?.resolvedPlan
      ? buildRunSheet({
          machine: chosenMachine,
          sequence: planResolution.resolvedPlan.resolvedSequence,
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
          <span className="bg-signal px-2 py-1 text-11 font-semibold tracking-label-lg uppercase">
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
            machineProfileError={machineReadError ?? profileReadError}
            onBack={() => setPlan(null)}
            onSkip={() => void submit(null)}
            onSave={() => void submit(plan)}
            onRunSheet={() => setRunSheetOpen(true)}
            saving={saving}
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
                    typed === lot.name ? "bg-signal" : "bg-transparent"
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
            <span className="font-mono text-11 text-brass">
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
            dragging ? "bg-signal" : "bg-transparent"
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
