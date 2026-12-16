import { useState } from "react";
import { api } from "../../../shared/api/client";
import type { RoastRecord, Roaster } from "../../../shared/api/contracts";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { errorStyle } from "../../../shared/ui/poster/page";

/** The batch size this roast was made for, on its roaster, when that size still exists. */
const sizeOf = (roast: RoastRecord, roaster: Roaster | null) => {
  if (!roaster) return null;
  const grams = roast.sheet?.nominalGrams ?? roast.intendedGrams ?? roast.chargeGrams;
  return roaster.sizes.find(s => s.slotId === roast.sheet?.slotId)
    ?? (grams == null ? null : roaster.sizes.find(s => s.grams === Math.round(grams))) ?? null;
};

/** Copies this roast's steps, as roasted, into its batch size's table on the Roasters page. */
export function UseAsTable({ roast, roaster }: { roast: RoastRecord; roaster: Roaster | null }) {
  const { put } = useCurrentRoaster();
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const size = sizeOf(roast, roaster);
  const rows = roast.rows.length ? roast.rows.map(({ why: _why, ...row }) => row) : roast.sourceRows;
  if (!roaster || !size || rows.length === 0) return null;
  const chargeC = roast.evidence?.plannedChargeC ?? roast.chargeC;
  const replace = async () => {
    try {
      put(await api.saveRoasterSize(roaster.id, size.grams, { revision: size.revision, chargeC, rows }));
      setDone(`The ${size.grams} g table on ${roaster.name} now has ${roast.number}'s ${rows.length} steps.`);
      setAsking(false);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  return (
    <>
      <button type="button" className="btn2" onClick={() => setAsking(true)}>Use as the {size.grams} g table</button>
      {asking && <div role="group" aria-label="Replace the table" style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 8, padding: 14, background: "var(--lime)" }}>
        <span>This replaces the {size.grams} g table on {roaster.name} with {roast.number}'s {rows.length} steps{chargeC == null ? "" : `, charge ${chargeC} °C`}. Every coffee uses it from the next batch.</span>
        <span style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn" onClick={() => void replace()}>Replace table</button>
          <button type="button" className="btn2" onClick={() => setAsking(false)}>Cancel</button>
        </span>
      </div>}
      {done && <p role="status" style={{ flexBasis: "100%", margin: 0 }}>{done}</p>}
      {error && <p role="alert" style={{ ...errorStyle, flexBasis: "100%" }}>{error}</p>}
    </>
  );
}
