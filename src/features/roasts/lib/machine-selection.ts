/**
 * Machine, then batch profile — and what stops being true when either changes.
 *
 * The hardcoded batch size this replaces was the visible bug. The one that
 * outlives it is STALE DERIVED STATE: a resolved plan, an evidence result or a
 * manual override that was computed against one numeric boundary and survives a
 * switch to another. Nothing on screen looks wrong, and the numbers underneath
 * belong to a profile the roaster is no longer looking at.
 */

export interface MachineOption {
  id: string;
  name: string;
  firstRoastHeuristicId: string | null;
}

export interface ProfileOption {
  id: string;
  machineId: string;
  nominalBatchSizeG: number;
  /** Null means INHERIT from the machine. */
  firstRoastHeuristicId: string | null;
}

/**
 * What quick entry is holding while the roaster works.
 *
 * Split deliberately into two halves. Everything above `greenLotId` is bound to
 * a machine and a profile; everything below is a fact about the coffee, which
 * does not stop being true because the roaster switched drums.
 */
/**
 * The minimum any profile-bound state must expose. Everything else is optional,
 * so the same two functions serve a plan draft (which holds only the two ids)
 * and a fuller selection (which also holds evidence and overrides).
 */
export interface ProfileBoundState {
  machineId: string | null;
  machineBatchProfileId: string | null;
}

export interface QuickEntrySelection extends ProfileBoundState {
  /** Snapshotted when planning, so a later calibration cannot rewrite history. */
  profileRevision: number | null;
  evidence: unknown | null;
  resolvedPlan: unknown | null;
  historyVotes: unknown[] | null;
  chargeOverride: string | null;
  earlyEnergyOverride: string | null;

  greenLotId: string | null;
  cupGoal: string;
  densityGramsPerLitre: number | null;
  moisturePct: number | null;
}

export const profilesForMachine = (
  profiles: readonly ProfileOption[],
  machineId: string | null,
): ProfileOption[] => profiles.filter((p) => p.machineId === machineId);

/**
 * Everything decided against the previous numeric boundary.
 *
 * A manual override is in here for a reason that is easy to miss: GENTLER on
 * the 800 g profile resolves to a different temperature than GENTLER on 900 g,
 * and the roaster chose it while looking at 800 g. Carrying the label across
 * would silently reassign the decision to a number they never saw.
 */
const PROFILE_BOUND_CLEAR_VALUES = {
  profileRevision: null,
  evidence: null,
  resolvedPlan: null,
  historyVotes: null,
  chargeOverride: null,
  earlyEnergyOverride: null,
  // PlanDraft stores editable profile numbers directly. Clear them before the
  // next REST read resolves; otherwise a failed or slow read leaves the old
  // profile's perfectly plausible-looking numbers on screen.
  chargeTempC: "",
  drying: "",
  maillard: "",
  development: "",
  deltaBtC: "",
  referenceRoastId: null,
} as const;

const clearProfileBound = <T extends ProfileBoundState>(state: T): T => {
  // Only clears keys the state actually has. Writing them unconditionally
  // would graft `evidence: null` onto a plan draft that never had one.
  const next = { ...state } as Record<string, unknown>;
  for (const [key, value] of Object.entries(PROFILE_BOUND_CLEAR_VALUES))
    if (key in next) next[key] = value;
  return next as T;
};

/**
 * Changing machine also drops the profile, because a profile belongs to exactly
 * one machine. Coffee facts survive — they were never machine facts.
 */
export const selectMachine = <T extends ProfileBoundState>(
  state: T,
  machineId: string | null,
): T =>
  machineId === state.machineId
    ? state
    : { ...clearProfileBound(state), machineId, machineBatchProfileId: null };

export const selectProfile = <T extends ProfileBoundState>(
  state: T,
  machineBatchProfileId: string | null,
  profiles: readonly ProfileOption[],
): T => {
  if (machineBatchProfileId != null) {
    const profile = profiles.find((p) => p.id === machineBatchProfileId);
    if (!profile || profile.machineId !== state.machineId)
      throw new Error(
        `profile ${machineBatchProfileId} does not belong to machine ${state.machineId}`,
      );
  }
  return machineBatchProfileId === state.machineBatchProfileId
    ? state
    : { ...clearProfileBound(state), machineBatchProfileId };
};

export type PlanningAvailability =
  | { available: true }
  | {
      available: false;
      reason: "NO_PROFILES" | "NO_PROFILE_SELECTED" | "NO_HEURISTIC";
      message: string;
    };

/**
 * Why planning is or is not available, in words the roaster can act on.
 *
 * Three situations, three different fixes — author a profile, choose one, or
 * configure a rule. Collapsing them into one "unavailable" tells nobody what to
 * do, and makes a perfectly usable machine look broken.
 */
export const planningAvailability = (
  machine: MachineOption,
  profile: ProfileOption | null,
  /**
   * Required, not defaulted. "No profile chosen yet" and "this machine has
   * none" are different answers, and a default would silently merge them.
   */
  profilesForThisMachine: readonly ProfileOption[],
): PlanningAvailability => {
  if (!profile)
    return profilesForThisMachine.length === 0
      ? {
          available: false,
          reason: "NO_PROFILES",
          message:
            "No batch profiles configured yet. You can still log a roast, but automatic planning is unavailable.",
        }
      : {
          available: false,
          reason: "NO_PROFILE_SELECTED",
          message: "Choose a batch size to plan this roast.",
        };

  // Null on the profile means INHERIT, so the machine's rule decides.
  const heuristicId = profile.firstRoastHeuristicId ?? machine.firstRoastHeuristicId;
  return heuristicId == null
    ? {
        available: false,
        reason: "NO_HEURISTIC",
        message:
          "Batch profile available, but no first-roast rule is configured for this machine.",
      }
    : { available: true };
};
