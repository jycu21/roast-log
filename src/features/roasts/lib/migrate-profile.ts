/**
 * What happens to roasts logged before batch profiles existed.
 *
 * Deliberately boring. A legacy roast either carries trustworthy explicit
 * intent that resolves to a real configured profile, or it gets null. There is
 * no clever recovery, because the whole value of the evidence model is that an
 * EMPTY POOL IS SAFER THAN A CONTAMINATED ONE: an empty pool says "no
 * evidence", a guessed one says "evidence".
 */

export interface ConfiguredProfile {
  id: string;
  machineId: string;
  nominalBatchSizeG: number;
}

export interface LegacyRoast {
  id: string;
  greenInGrams: number | null;
  roasterId: string | null;
  /** What the roaster PLANNED, where an old record happens to hold it. */
  plannedMachineId: string | null;
  plannedBatchSizeG: number | null;
}

/** Planned intent that names no configured profile. Kept, never acted on. */
export interface UnresolvedIntent {
  machineId: string;
  batchSizeGrams: number;
}

export interface MigratedRoast extends LegacyRoast {
  machineBatchProfileId: string | null;
  profileAssignedByHand: boolean;
  unresolvedIntent: UnresolvedIntent | null;
}

const findConfigured = (
  profiles: readonly ConfiguredProfile[],
  machineId: string,
  batchSizeGrams: number,
): ConfiguredProfile | undefined =>
  profiles.find(
    (p) => p.machineId === machineId && p.nominalBatchSizeG === batchSizeGrams,
  );

/**
 * greenInGrams IS A SCALE READING. It is never the profile.
 *
 * 598 g must not map to the 600 g profile. It is what the scale said after the
 * roaster stopped pouring, and it could have been a 600 g plan slightly under,
 * a deliberate 595 g test, or a 1000 g profile abandoned early. The profile is
 * what the roaster INTENDED; the weight is what HAPPENED; no arithmetic
 * recovers the first from the second. 600 g is no more knowable than 598.
 *
 * Explicit planned intent is different — but it must RESOLVE. Naming a machine
 * and a size says what they meant; it does not conjure a MachineBatchProfile
 * that never existed. Assigning a phantom "m10-650" would give it an evidence
 * pool of its own, anchored to a configuration nobody ever ran.
 *
 * Unresolvable intent is kept as context rather than discarded: "you planned
 * 650 g on the M10" stays true and a human may still act on it.
 */
export const migrateProfile = (
  roast: LegacyRoast,
  configured: readonly ConfiguredProfile[],
): MigratedRoast => {
  const { plannedMachineId, plannedBatchSizeG } = roast;

  // Both halves, or neither. Half an intention resolves to nothing.
  if (plannedMachineId == null || plannedBatchSizeG == null)
    return { ...roast, machineBatchProfileId: null, profileAssignedByHand: false, unresolvedIntent: null };

  const match = findConfigured(configured, plannedMachineId, plannedBatchSizeG);
  return match
    ? { ...roast, machineBatchProfileId: match.id, profileAssignedByHand: false, unresolvedIntent: null }
    : {
        ...roast,
        machineBatchProfileId: null,
        profileAssignedByHand: false,
        unresolvedIntent: { machineId: plannedMachineId, batchSizeGrams: plannedBatchSizeG },
      };
};

/**
 * A human says what an old roast was. The one path that fills in a null.
 *
 * Still validated: a person may know which drum they used and still mistype an
 * id, and an unconfigured id would anchor a pool exactly like an inferred one.
 */
export const assignProfileByHand = (
  roast: MigratedRoast,
  machineBatchProfileId: string,
  configured: readonly ConfiguredProfile[],
): MigratedRoast => {
  if (!configured.some((p) => p.id === machineBatchProfileId))
    throw new Error(`${machineBatchProfileId} is not a configured profile`);
  return { ...roast, machineBatchProfileId, profileAssignedByHand: true };
};
