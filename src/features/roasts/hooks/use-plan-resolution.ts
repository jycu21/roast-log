import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../../shared/api/client";
import type {
  ResolvePlanAction,
  ResolvePlanResponse,
  StartingPointsResponse,
} from "../../../shared/api/contracts";
import type { MachineBatchProfile } from "../../../entities/roast/batch-profile";
import type { ProfileOption } from "../lib/machine-selection";
import {
  machineFromApi,
  profileFromApi,
  profileOptionFromApi,
  type ReadMachine,
} from "../lib/rest-machine-profile";
import type { CupGoalValue } from "../../../entities/roast/cup-goal";

/**
 * Everything a planning surface needs from the server, and nothing it decides
 * for itself.
 *
 * EXTRACTED, NOT REWRITTEN. Quick entry owned these five effects; the Plan
 * Roast page needs precisely the same ones, and two copies of "when is a
 * resolved plan stale?" is how the two screens end up disagreeing about which
 * profile a number belongs to. The rules here are unchanged from the ones quick
 * entry shipped with — this file only moved them.
 *
 * THE FRONTEND DOES NOT PLAN. It gathers the inputs, asks
 * `POST /api/plans/resolve`, and renders what comes back. History precedence,
 * green-measurement rules, cup-goal offsets, same-lot selection and borrowing
 * eligibility all live behind that call and none of them are reimplemented
 * here. `startingPoint.offerable` in the response is what decides whether a
 * manual previous-roast choice is even on the table — never a client-side
 * guess about how established a coffee is.
 */
export interface PlanResolution {
  machines: ReadMachine[];
  profiles: ProfileOption[];
  /** Complete mutable profile state from GET /api/profiles/:profileId. */
  configuredProfile: MachineBatchProfile | null;
  machineProfileError: string | null;

  resolution: ResolvePlanResponse | null;
  loading: boolean;
  error: string | null;
  /** Re-resolve with an explicit human choice. Never applied speculatively. */
  requestAction: (action: ResolvePlanAction) => void;

  startingPoints: StartingPointsResponse | null;
  startingPointsLoading: boolean;
  startingPointsError: string | null;
  browseStartingPoints: (browsing: boolean) => void;
}

export function usePlanResolution({
  enabled,
  machineId,
  profileId,
  greenLotId,
  cupGoal,
  noLotMessage,
  onMachinesLoaded,
  onResolved,
}: {
  /** False keeps every request unmade — nothing is fetched for a closed form. */
  enabled: boolean;
  machineId: string | null;
  profileId: string | null;
  greenLotId: string | null;
  cupGoal: CupGoalValue;
  /** What to say when planning is blocked only by the lot not existing yet. */
  noLotMessage: string;
  /** The machine last used, offered as a preselection. Never a profile. */
  onMachinesLoaded?: (lastUsedMachineId: string | null) => void;
  onResolved?: (resolution: ResolvePlanResponse) => void;
}): PlanResolution {
  const [machines, setMachines] = useState<ReadMachine[]>([]);
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);
  const [configuredProfile, setConfiguredProfile] =
    useState<MachineBatchProfile | null>(null);
  const [machineReadError, setMachineReadError] = useState<string | null>(null);
  const [profileReadError, setProfileReadError] = useState<string | null>(null);

  const [resolution, setResolution] = useState<ResolvePlanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [action, setAction] = useState<{
    profileId: string;
    greenLotId: string;
    cupGoal: CupGoalValue;
    action: ResolvePlanAction;
  }>();

  const [browsing, setBrowsing] = useState(false);
  const [startingPoints, setStartingPoints] =
    useState<StartingPointsResponse | null>(null);
  const [startingPointsLoading, setStartingPointsLoading] = useState(false);
  const [startingPointsError, setStartingPointsError] = useState<string | null>(
    null,
  );

  /**
   * Callbacks through a ref.
   *
   * They are called from effects whose dependency lists must contain only the
   * planning inputs. A caller's inline arrow is a new function on every render,
   * and putting it in the list would re-resolve the plan on every keystroke
   * elsewhere in the form.
   */
  const callbacks = useRef({ onMachinesLoaded, onResolved });
  callbacks.current = { onMachinesLoaded, onResolved };

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    setMachineReadError(null);

    void api
      .machines()
      .then((read) => {
        if (!current) return;
        const active = read.filter((machine) => machine.active);
        setMachines(active.map(machineFromApi));

        // Last use may preselect the machine. A batch profile is never inferred
        // or preselected: its identity still requires an explicit choice,
        // because choosing 800 g when the roaster meant 1000 g contaminates the
        // evidence pool far more seriously than defaulting to the usual drum.
        const lastUsed = active
          .filter((machine) => machine.lastUsedAt !== null)
          .sort((a, b) => (a.lastUsedAt ?? "").localeCompare(b.lastUsedAt ?? ""))
          .at(-1);
        callbacks.current.onMachinesLoaded?.(lastUsed?.id ?? null);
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
  }, [enabled]);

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
    setConfiguredProfile(null);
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
        setConfiguredProfile(profile);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setConfiguredProfile(null);
        setProfileReadError(
          `Could not load the selected batch profile from REST. ${reason instanceof Error ? reason.message : "Unknown error."}`,
        );
      });

    return () => {
      current = false;
    };
  }, [machineId, profileId]);

  // A human choice belongs to the inputs it was made against. Changing the
  // profile, the lot or the cup goal retires it rather than silently applying
  // it to a different question.
  useEffect(() => {
    setAction((current) =>
      current?.profileId === profileId &&
      current.greenLotId === greenLotId &&
      current.cupGoal === cupGoal
        ? current
        : undefined,
    );
  }, [cupGoal, greenLotId, profileId]);

  const configuredProfileId = configuredProfile?.id ?? null;

  useEffect(() => {
    // The VALUES clear immediately — a plan resolved against 600 g must never
    // sit on screen under a 1000 g heading. The LOADING FLAG does not, and that
    // distinction is what stops the screen flickering.
    //
    // Selecting a profile runs this effect twice: once when the id changes, and
    // again when `api.profile` returns the full profile it waits on. Setting
    // loading false on the first pass left a window where nothing was loading,
    // erroring or resolved — so the whole section unmounted and the form
    // collapsed, then grew back a frame later.
    setResolution(null);
    setError(null);
    // Nothing the operator merely LOOKED AT survives a change of profile, lot
    // or cup goal. A candidate list left standing across that change would be
    // answers to a question nobody is asking any more.
    setBrowsing(false);
    setStartingPoints(null);
    setStartingPointsError(null);

    const willResolve = enabled && profileId !== null && greenLotId !== null;
    setLoading(willResolve);

    if (!enabled || profileId === null) return;
    if (greenLotId === null) {
      setError(noLotMessage);
      return;
    }
    // Still waiting on the full profile. Loading stays true across the gap so
    // the section holds its place rather than vanishing and returning.
    if (configuredProfileId !== profileId) return;

    let current = true;
    const applicable =
      action?.profileId === profileId &&
      action.greenLotId === greenLotId &&
      action.cupGoal === cupGoal
        ? action.action
        : undefined;

    void api
      .resolvePlan({
        machineBatchProfileId: profileId,
        greenLotId,
        cupGoal,
        ...(applicable ? { action: applicable } : {}),
      })
      .then((resolved) => {
        if (!current) return;
        setResolution(resolved);
        callbacks.current.onResolved?.(resolved);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setError(
          `Could not resolve this plan from REST. ${reason instanceof Error ? reason.message : "Unknown error."}`,
        );
      })
      .finally(() => {
        if (current) setLoading(false);
      });

    return () => {
      current = false;
    };
  }, [
    action,
    configuredProfileId,
    cupGoal,
    enabled,
    greenLotId,
    noLotMessage,
    profileId,
  ]);

  /**
   * The candidate list, fetched ONLY once the operator opens the picker.
   *
   * A separate read from plan resolution on purpose: it is current state, it is
   * not part of the decision, and it is not stored with the accepted plan.
   * Resolving a plan must not pay for a list nobody asked to see.
   */
  useEffect(() => {
    if (!browsing || profileId === null || greenLotId === null) return;
    let current = true;
    setStartingPointsLoading(true);
    setStartingPointsError(null);

    void api
      .startingPoints({ machineBatchProfileId: profileId, greenLotId })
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
  }, [browsing, greenLotId, profileId]);

  const requestAction = useCallback(
    (next: ResolvePlanAction) => {
      if (profileId === null || greenLotId === null) return;
      setAction({ profileId, greenLotId, cupGoal, action: next });
    },
    [cupGoal, greenLotId, profileId],
  );

  return {
    machines,
    profiles,
    configuredProfile,
    machineProfileError: machineReadError ?? profileReadError,
    resolution,
    loading,
    error,
    requestAction,
    startingPoints,
    startingPointsLoading,
    startingPointsError,
    browseStartingPoints: setBrowsing,
  };
}
