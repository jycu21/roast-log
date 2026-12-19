import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { RoastSummary } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { useCanEdit } from "../../../shared/session/can-edit";
import { EmptyBox } from "../../../shared/ui/poster/list-parts";
import { LoadFailed, PageBand, helperStyle } from "../../../shared/ui/poster/page";
import { BLANK, shortDay } from "../../../entities/roast-log/display";
import { batchState, byDay, finishOrder, localTime, parseGrams, pendingLine, stillToDo } from "../lib/pending";

export const pendingResource = { key: "pending", load: api.draftRoasts } satisfies ResourceSpec<RoastSummary[]>;

export function PendingPage() {
  const { resource, reload } = useResource(pendingResource.load, pendingResource.key);
  const { current } = useCurrentRoaster();
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const drafts = resource.data.filter((r) => current === null || r.roasterId === current.id);
  return <Pending drafts={drafts} reload={reload} />;
}

function Pending({ drafts, reload }: { drafts: RoastSummary[]; reload: () => Promise<void> }) {
  const canEdit = useCanEdit();
  const groups = byDay(drafts);
  const first = finishOrder(drafts)[0];

  return (
    <div className="pending" style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 640 }}>
      <PageBand title="Roasts to finish" below={drafts.length === 0 ? undefined : pendingLine(drafts, groups.length === 1 ? groups[0]!.day : null)} gap={10} />
      {drafts.length === 0 ? <EmptyBox heading="No roasts to finish." /> : null}
      {groups.map((group) => (
        <section key={group.day} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {groups.length > 1 ? <span className="lbl" style={{ color: "var(--ink)" }}>{shortDay(group.day)}</span> : null}
          {group.roasts.map((roast) => <PendingRoast key={roast.id} roast={roast} canEdit={canEdit} reload={reload} />)}
        </section>
      ))}
      {canEdit && <Link to="/record" search={{}} className="btn" style={{ width: "100%", boxSizing: "border-box", height: 56, fontSize: 16, padding: 0 }}>+ Record next roast</Link>}
      {!canEdit || first === undefined ? null : (
        <>
          <Link to="/roasts/$roastId/record" params={{ roastId: first.id }} search={{ pending: true }} className="btn2" style={{ width: "100%", boxSizing: "border-box", padding: 0 }}>
            Finish details · {drafts.length}
          </Link>
          <span style={helperStyle}>Finish details goes through each roast in turn: times and temperatures from the photos, settings you changed, Agtron and notes.</span>
        </>
      )}
    </div>
  );
}

const lossText = (green: number, roasted: number) => `${((100 * (green - roasted)) / green).toFixed(1)}%`;

/** One pending roast: its roasted weight goes in here, and it says what is left to fill in. */
function PendingRoast({ roast, canEdit, reload }: { roast: RoastSummary; canEdit: boolean; reload: () => Promise<void> }) {
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [savedHere, setSavedHere] = useState(false);
  const state = batchState(roast);
  const green = roast.chargeGrams;
  const save = async () => {
    if (typed.trim() === "") return setNote(null);
    const grams = parseGrams(typed);
    if (grams === null || grams <= 0 || (green !== null && grams >= green))
      return setNote({ text: green === null ? "Enter the roasted weight in grams." : `Roasted weight must be less than ${green} g.`, error: true });
    try {
      await api.saveRoastedWeight(roast.id, grams, crypto.randomUUID(), roast.revision);
      setSavedHere(true);
      setNote({ text: `Saved. Weight loss ${green === null ? BLANK : lossText(green, grams)}`, error: false });
      await reload();
    } catch (reason) {
      setNote({ text: reason instanceof Error ? reason.message : "Weight didn't save. Try again.", error: true });
    }
  };
  const asking = canEdit && (state === "NEEDS_WEIGHT" || savedHere);
  const left = stillToDo(roast);
  return (
    <article aria-label={roast.number} style={{
      background: state === "NEEDS_WEIGHT" ? "var(--lime-soft)" : "var(--card)", border: "1px solid var(--line)", padding: 14,
      display: "flex", flexDirection: "column", gap: 10,
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 20, fontWeight: 600 }}>{roast.number}</span>
          <span style={{ fontSize: 13 }}>{roast.lotTitle} · {green ?? BLANK} g green · {localTime(roast.roastedAt)}</span>
        </div>
        <span className="lbl" style={{ color: "var(--ink)", border: "1px solid var(--ink)", padding: "3px 6px", whiteSpace: "nowrap" }}>
          {state === "NEEDS_WEIGHT" ? "Needs weight" : "Needs details"}
        </span>
      </div>
      {asking ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <input className="in" inputMode="decimal" aria-label={`Roasted weight of ${roast.number} · g`} placeholder="Roasted weight · g"
            value={typed} onChange={(e) => { setTyped(e.target.value); setNote(null); }} onBlur={() => void save()}
            style={{ fontSize: 18, height: 48 }} />
          <small role={note?.error ? "alert" : undefined} style={{ color: note?.error ? "var(--error, #b8321b)" : "var(--muted)" }}>
            {note?.text ?? "Saves when you leave the box."}
          </small>
        </div>
      ) : roast.roastedGrams !== null && green !== null ? (
        <span style={{ fontSize: 13 }}>{roast.roastedGrams} g roasted · {lossText(green, roast.roastedGrams)} loss</span>
      ) : roast.weightNotTaken ? <span style={{ fontSize: 13 }}>No roasted weight taken</span> : null}
      {left.length > 0 && <span style={{ fontSize: 13, color: "var(--muted)" }}>Still to do: {left.join(", ")}</span>}
      {canEdit
        ? <Link to="/roasts/$roastId/record" params={{ roastId: roast.id }} search={{ pending: true }} aria-label={`Finish details for ${roast.number}`}
            style={{ alignSelf: "flex-start", fontSize: 14, fontWeight: 500 }}>Finish details →</Link>
        : <Link to="/roasts/$roastId" params={{ roastId: roast.id }} style={{ alignSelf: "flex-start", fontSize: 14 }}>Open {roast.number} →</Link>}
    </article>
  );
}
