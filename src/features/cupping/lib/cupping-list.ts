import type { RoastSummary } from "../../../shared/api/contracts";

/** The Cupping section's list: roasts still to cup, then cupped ones, each newest roast first. */
export const cuppingList = (roasts: readonly RoastSummary[]) => {
  const newestFirst = [...roasts].sort((a, b) => b.roastDate.localeCompare(a.roastDate) || b.number.localeCompare(a.number));
  return {
    waiting: newestFirst.filter((roast) => roast.cuppedOn === null),
    cupped: newestFirst.filter((roast) => roast.cuppedOn !== null),
  };
};
