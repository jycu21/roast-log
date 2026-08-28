import type { MachineBatchProfile } from "./batch-profile";
import type { Sourced } from "./number-source";
import type { Range } from "./step-trigger";

/**
 * Deliberate finishing intent, separate from executable machine/load behavior.
 *
 * The current persisted profile shape predates this responsibility split and
 * stores these two leaves flat. This adapter is the compatibility boundary:
 * batch-prior code does not own them, while historical JSON and resolved values
 * remain unchanged.
 */
export interface RoastTargetBaseline {
  developmentSeconds: Sourced<Range>;
  deltaBtC: Sourced<Range>;
}

export const roastTargetBaselineFromProfile = (
  profile: Pick<MachineBatchProfile, "developmentSeconds" | "deltaBtC">,
): RoastTargetBaseline => ({
  developmentSeconds: profile.developmentSeconds,
  deltaBtC: profile.deltaBtC,
});
