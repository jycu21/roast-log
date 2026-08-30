import { useCallback, useEffect, useState } from "react";
import { useRoastDetail } from "../../hooks/use-roast-api";
import { runSheetForRoast } from "../../lib/run-sheet-for-roast";
import { ActiveRunSheet } from "./active-run-sheet";
import { planBasis } from "../../lib/plan-basis";
import { RouteNotFound, RoutePending } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import { profileById } from "../../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../../entities/roast/machine";
import { api } from "../../../../shared/api/client";
import type {
  AbortReason,
  RoastEvent,
  RoastMilestone,
} from "../../../../shared/api/contracts";

/**
 * The run sheet for a saved roast, fetched by id.
 *
 * Its own route rather than local state, because of where it gets read: beside
 * the machine for ten minutes, on a device that will be put down and picked up.
 * Local state loses it to a refresh or a back gesture.
 *
 * WHICH SHEET RENDERS IS DERIVED, NOT CHOSEN. A roast with a charge event and
 * no drop is being roasted right now and gets the active surface; anything else
 * is a document. The one exception is READY — pre-charge, entered by pressing
 * Start roast — which is UI state only, holds no evidence, and so costs nothing
 * when a refresh drops it back to the document.
 */
export function RoastRunSheet({
  roastId,
  onDismiss,
  onFinish,
}: {
  roastId: string;
  onDismiss: () => void;
  /** Where "Finish roast" goes. The minimal post-drop capture lives there. */
  onFinish: () => void;
}) {
  const { data: roast, loading, error } = useRoastDetail(roastId);

  const [events, setEvents] = useState<RoastEvent[]>([]);
  const [recording, setRecording] = useState<RoastMilestone | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void api
      .roastEvents(roastId)
      .then((read) => {
        if (current) setEvents(read);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setEventsError(
          `Could not load this roast's marks. ${reason instanceof Error ? reason.message : "Unknown error."}`,
        );
      });
    return () => {
      current = false;
    };
  }, [roastId]);

  const record = useCallback(
    (milestone: RoastMilestone, extra?: { abortReason?: AbortReason }) => {
      // One request at a time. The button is already inert once its event
      // exists; this closes the window between the press and the response,
      // where a second tap would create a second observation of one moment.
      if (recording !== null) return;
      setRecording(milestone);
      setEventsError(null);
      const occurredAt = new Date().toISOString();
      void api
        .recordRoastEvent(roastId, {
          milestone,
          occurredAt,
          captureSource: "CAPTURED_LIVE",
          ...(extra?.abortReason ? { abortReason: extra.abortReason } : {}),
        })
        .then((saved) => {
          // Replace rather than append: the server owns `atSeconds`, and its
          // copy is the one every other surface will read.
          setEvents((current) => [
            ...current.filter((event) => event.id !== saved.id),
            saved,
          ]);
        })
        .catch((reason: unknown) => {
          setEventsError(
            `Could not save that mark. ${reason instanceof Error ? reason.message : "Unknown error."} The roast is not affected — try again.`,
          );
        })
        .finally(() => setRecording(null));
    },
    [recording, roastId],
  );

  if (error) return <AppErrorBoundary error={error} />;
  if (loading && !roast) return <RoutePending />;
  if (!roast)
    return (
      <RouteNotFound
        title="No such roast."
        detail={`Nothing is on the books under ${roastId}.`}
      />
    );

  // The profile the roast RAN ON. Still looked up against the M10's authored
  // configuration — that is the pre-existing shape of this adapter and no other
  // machine has authored profiles yet — but it is only a fallback now: a roast
  // with an accepted plan reads its sequence and its columns from the snapshot.
  const batchProfile = profileById(M10_CONFIG, roast.machineBatchProfileId);
  const built = runSheetForRoast({ ...roast, batchProfile });

  // No plan and no recorded batch profile means no targets — and a sheet built
  // from nothing would look exactly like a sheet built from something.
  if (!built)
    return (
      <RouteNotFound
        title="No run sheet for this roast."
        detail="It has no plan, and no batch profile was recorded — so there is nothing to build a sheet from."
      />
    );

  const snapshot = roast.savedPlan?.resolution ?? null;

  return (
    <ActiveRunSheet
      sheet={built.sheet}
      sequence={built.sequence}
      context={{
        machineName: snapshot?.machineSnapshot.name ?? roast.roaster?.name ?? null,
        // Machine plus the batch WEIGHT the plan was accepted at. The backend
        // publishes no durable display label for a MachineBatchProfile, so
        // nothing here invents one.
        profileLabel: profileLabel(
          snapshot?.machineSnapshot.name ?? roast.roaster?.name ?? null,
          batchProfile?.nominalBatchSizeG ?? null,
        ),
        plannedGrams: roast.plannedGreenInGrams ?? roast.greenInGrams,
        // The plan's own basis, named once at the top of the sheet.
        basis: snapshot ? planBasis(snapshot) : null,
      }}
      events={events}
      // The route ALWAYS shows the operational sheet. Pre-charge is a state of
      // that screen — "ready to charge" — rather than a separate document you
      // have to press past; the document view survives for the plan preview
      // inside quick entry, where there is no roast to charge.
      startedInUi={true}
      onRecord={record}
      onExit={onDismiss}
      onFinish={onFinish}
      recording={recording}
      error={eventsError}
    />
  );
}

/**
 * How the batch profile is named on this sheet.
 *
 * Two facts that already exist on the record: the machine the plan was accepted
 * against, and that profile's own nominal batch size. Never a name this app
 * invented, and never the weight that actually went on the scale — that is a
 * separate fact and it has its own line.
 */
const profileLabel = (
  machineName: string | null,
  nominalBatchSizeG: number | null,
): string | null =>
  machineName === null
    ? null
    : nominalBatchSizeG === null
      ? machineName
      : `${machineName} · ${nominalBatchSizeG} g batch profile`;
