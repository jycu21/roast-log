import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { RoastSummary } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { useCanEdit } from "../../../shared/session/can-edit";
import { EmptyBox } from "../../../shared/ui/poster/list-parts";
import { LoadFailed, PageBand, helperStyle } from "../../../shared/ui/poster/page";
import { BLANK, lossText, lossWorking, shortDay } from "../../../entities/roast-log/display";
import { byDay, finishOrder, localTime, parseGrams, pendingLine } from "../lib/pending";

export const pendingResource = { key: "pending", load: api.draftRoasts } satisfies ResourceSpec<RoastSummary[]>;

export function PendingPage() {
  const { resource, reload } = useResource(pendingResource.load, pendingResource.key);
  const { current } = useCurrentRoaster();
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const drafts = resource.data.filter((r) => current === null || r.roasterId === current.id);
  return <Pending drafts={drafts} />;
}

/** The weight as typed, read against the roast's green weight. */
const weighed = (text: string, green: number | null) => {
  if (text.trim() === "") return { state: "blank" as const };
  const grams = parseGrams(text);
  return grams !== null && (green === null || grams < green) ? { state: "ok" as const, grams } : { state: "bad" as const };
};

function Pending({ drafts }: { drafts: RoastSummary[] }) {
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(drafts.map((r) => [r.id, r.roastedGrams === null ? "" : String(r.roastedGrams)])));
  const [saved, setSaved] = useState<Record<string, number | null>>(() => Object.fromEntries(drafts.map((r) => [r.id, r.roastedGrams])));
  const [failed, setFailed] = useState<string | null>(null);
  const canEdit = useCanEdit();

  const attempts = useRef(new Map<string, { grams: number | null; id: ReturnType<typeof crypto.randomUUID>; revision?: number }>());
  const current = drafts.map((r) => {
    const read = weighed(typed[r.id] ?? "", r.chargeGrams);
    return { ...r, roastedGrams: read.state === "ok" ? read.grams : null, read };
  });
  const groups = byDay(current);
  const first = finishOrder(drafts)[0];

  const store = async (roast: RoastSummary) => {
    const read = weighed(typed[roast.id] ?? "", roast.chargeGrams);
    if (read.state === "bad") return;
    const grams = read.state === "ok" ? read.grams : null;
    if (saved[roast.id] === grams) return;
    try {
      const last = attempts.current.get(roast.id);
      const attempt = last?.grams === grams ? last : {
        grams, id: crypto.randomUUID(), revision: last?.revision ?? roast.revision,
      };
      attempts.current.set(roast.id, attempt);
      const result = await api.saveRoastedWeight(roast.id, grams, attempt.id, attempt.revision);
      attempts.current.set(roast.id, { ...attempt, revision: result.revision });
      setSaved((was) => ({ ...was, [roast.id]: grams }));
      setFailed(null);
    } catch (reason) {
      setFailed(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <div className="pending" style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 640 }}>
      <PageBand title="Batches pending info" below={drafts.length === 0 ? undefined : pendingLine(current, groups.length === 1 ? groups[0]!.day : null)} gap={10} />
      {drafts.length === 0 ? <EmptyBox heading="No batches pending." /> : null}
      {groups.map((group) => (
        <section key={group.day} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {groups.length > 1 ? <span className="lbl" style={{ color: "var(--ink)" }}>{shortDay(group.day)}</span> : null}
          {group.roasts.map((roast) => {
            const needsWeight = roast.read.state !== "ok";
            const green = roast.chargeGrams;
            const hint = roast.read.state === "bad"
              ? `Roasted weight must be less than ${green ?? BLANK} g.`
              : roast.read.state === "ok" && green !== null ? lossWorking(green, roast.read.grams) : "Loss fills in when you enter the weight.";
            return (
              <div key={roast.id}
                style={{ background: needsWeight ? "var(--lime)" : "var(--card)", border: `1px solid ${needsWeight ? "var(--lime)" : "var(--line)"}`, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {canEdit
                      ? <Link to="/roasts/$roastId/record" params={{ roastId: roast.id }} search={{ pending: true }} style={{ fontSize: 20, fontWeight: 600 }}>{roast.number}</Link>
                      : <Link to="/roasts/$roastId" params={{ roastId: roast.id }} style={{ fontSize: 20, fontWeight: 600 }}>{roast.number}</Link>}
                    <span style={{ fontSize: 13 }}>{roast.lotTitle} · {green ?? BLANK} g green · {localTime(roast.roastedAt)}</span>
                  </div>
                  <span className="lbl" style={{ color: "var(--ink)", border: "1px solid var(--ink)", padding: "3px 6px", whiteSpace: "nowrap" }}>
                    {needsWeight ? "Needs weight" : "Needs details"}
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "end" }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span className="lbl">Roasted weight · g</span>
                    <input className="in" inputMode="decimal" placeholder={canEdit ? "Weigh after cooling" : "Not weighed yet"} value={typed[roast.id] ?? ""} readOnly={!canEdit}
                      aria-invalid={roast.read.state === "bad" ? true : undefined}
                      onChange={(event) => setTyped((was) => ({ ...was, [roast.id]: event.target.value }))}
                      onBlur={() => { if (canEdit) void store(roast); }}
                      style={{ fontSize: 20, height: 50, fontWeight: 500, ...(roast.read.state === "bad" ? { borderColor: "var(--error)" } : {}) }} />
                  </label>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 92 }}>
                    <span className="lbl">Weight loss</span>
                    <span style={{ height: 50, display: "flex", alignItems: "center", fontSize: 22, fontWeight: 500 }}>
                      {roast.read.state === "ok" && green !== null ? lossText((green - roast.read.grams) / green) : BLANK}
                    </span>
                  </div>
                </div>
                {canEdit && <span role={roast.read.state === "bad" ? "alert" : undefined} style={{ fontSize: 12, color: roast.read.state === "bad" ? "var(--error)" : "var(--muted)" }}>{hint}</span>}
              </div>
            );
          })}
        </section>
      ))}
      {failed === null ? null : <p role="alert" style={{ margin: 0, fontSize: 13, color: "var(--error)" }}>{failed}</p>}
      {canEdit && <Link to="/record" search={{}} className="btn" style={{ width: "100%", boxSizing: "border-box", height: 56, fontSize: 16, padding: 0 }}>+ Record next roast</Link>}
      {!canEdit || first === undefined ? null : (
        <>
          <Link to="/roasts/$roastId/record" params={{ roastId: first.id }} search={{ pending: true }} className="btn2" style={{ width: "100%", boxSizing: "border-box", padding: 0 }}>
            Finish details · {drafts.length}
          </Link>
          <span style={helperStyle}>Finish details goes through each roast: milestones from the photos, settings you changed, Agtron and notes.</span>
        </>
      )}
    </div>
  );
}
