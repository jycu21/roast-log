import { useState } from "react";
import { api } from "../../api/client";
import { errorStyle } from "./page";

/**
 * Delete a roast, after a second press. Its charge goes back into the lot and
 * its plan opens again; a finished roast also loses its photos and cupping.
 */
export function DeleteRoast({
  roast,
  lotTitle,
  onDeleted,
}: {
  roast: { id: string; number: string; chargeGrams: number | null; draft: boolean };
  lotTitle: string;
  onDeleted: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteRoastRecord(roast.id);
      onDeleted();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  };

  if (!asking)
    return (
      <div>
        <button type="button" className="chip" onClick={() => setAsking(true)}>{roast.draft ? "Delete draft" : "Delete roast"}</button>
      </div>
    );
  const back = roast.chargeGrams === null ? "" : ` Its ${roast.chargeGrams} g go back to ${lotTitle}.`;
  const lost = roast.draft ? "" : " Its photos, cupping and notes go too. This can't be undone.";
  return (
    <div role="group" aria-label={`Delete ${roast.number}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      <span style={{ fontSize: 14, flex: "1 1 260px" }}>Delete {roast.number}?{back}{lost}</span>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn" style={{ height: 44, background: "var(--error)" }} disabled={busy} onClick={() => void remove()}>Delete</button>
        <button type="button" className="btn2" style={{ height: 44 }} disabled={busy} onClick={() => setAsking(false)}>Keep</button>
      </div>
      {error ? <p role="alert" style={{ ...errorStyle, flexBasis: "100%" }}>{error}</p> : null}
    </div>
  );
}
