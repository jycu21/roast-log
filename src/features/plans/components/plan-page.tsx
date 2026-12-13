import { CompactSheet } from "./compact-sheet";
import { needsTypedSheet, validateManualSheet } from "../../../entities/run-sheet/manual-sheet";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Link, redirect, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { Lot, LotProfile, Plan, PlanFields, RoastSummary, Roaster, RunSheetRow } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { ChipSelect } from "../../../shared/ui/poster/chip-select";
import { LoadFailed, PageBand, errorStyle, h2Style, helperStyle } from "../../../shared/ui/poster/page";
import { useCanEdit } from "../../../shared/session/can-edit";
import { reviewedSheet } from "../../../entities/run-sheet/execution";
import { RunSheetTable, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { changeCountLine, changeLines, diffRunSheet } from "../../../entities/run-sheet/run-sheet";
import { formatDay, lotTitle, parseDay } from "../../../entities/roast-log/display";
import { parseCharge, planSources, planStarts, roastSources, sourceWord, startingGrams, type PlanSource, type PlanSourceKind, type PlanStart, type RoastSource } from "../lib/plan";
import { localDay } from "../../../shared/lib/local-day";

export type PlanTarget =
  | { kind: "new"; lotId: string; grams?: number; roasterId?: string }
  | { kind: "edit"; planId: string };

const today = () => localDay(new Date());

const loadPlan = (target: PlanTarget) => async () => {
  const plan = target.kind === "edit" ? await api.plan(target.planId) : null;
  const lotId = plan?.lotId ?? (target.kind === "new" ? target.lotId : "");
  const [lot, profiles, lots, roasts, open] = await Promise.all([
    api.greenLot(lotId),
    api.lotProfiles(lotId),
    plan === null ? api.greenLots().then((list) => list.lots) : [],
    api.roastRecords(), api.openPlans(),
  ]);
  const objectives = new Map<string, string>();
  for (const { sheet } of [...open, ...roasts]) {
    if (sheet?.objective && !objectives.has(sheet.objective.key)) objectives.set(sheet.objective.key, sheet.objective.label);
  }
  return { plan, lot, profiles, lots, roasts, objectives };
};

/**
 * For Plan a roast in the sidebar, which has no lot in hand: start the plan on
 * the newest lot (the plan page offers the others), or add a lot when there is
 * none. On a failed load it returns, and the plan page shows the failure.
 */
export async function planForNewestLot(search: { grams?: number; roasterId?: string }): Promise<void> {
  const lots = await api.greenLots().then((list) => list.lots, () => null);
  if (lots === null) return;
  const [newest] = lots;
  throw newest === undefined
    ? redirect({ to: "/green-lots/new", replace: true })
    : redirect({ to: "/plans/new", search: { ...search, lotId: newest.id }, replace: true });
}

/** Plan the roast: a new plan for a lot, or an existing one until its roast is recorded. */
export const planResource = (target: PlanTarget) => ({
  key: target.kind === "edit" ? `plan:${target.planId}` : `plan:new:${target.lotId}:${target.grams ?? ""}:${target.roasterId ?? ""}`,
  load: loadPlan(target),
}) satisfies ResourceSpec<unknown>;

export function PlanPage({ target }: { target: PlanTarget }) {
  const spec = planResource(target);
  const { resource, reload } = useResource(spec.load, spec.key);
  const { roasters, current } = useCurrentRoaster();
  const navigate = useNavigate();

  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state === "failed") return null;
  const { plan, lot, profiles, lots, roasts } = resource.data;
  const roasterId = plan?.roasterId ?? (target.kind === "new" ? target.roasterId : undefined) ?? current?.id;
  const roaster = roasters.data.find((r) => r.id === roasterId);
  if (roaster === undefined) return null;
  const asked = target.kind === "new" ? target.grams : undefined;
  const grams = plan?.grams ?? asked ?? startingGrams(roaster, profiles);
  return (
    <PlanEditor key={spec.key} objectives={resource.data.objectives} lot={lot} profiles={profiles} roasts={roasts} roasters={roasters.data} roaster={roaster} plan={plan} grams={grams}
      lotPicker={plan === null ? (
        <ChipSelect label="Lot" value={lot.id} options={lots.map((l) => [l.id, lotTitle(l)] as const)} picked
          onChange={(lotId) => void navigate({ to: "/plans/new", search: { lotId }, replace: true })} />
      ) : null} />
  );
}

interface SheetStart {
  kind: PlanSourceKind | "ROAST";
  rows: RunSheetRow[];
  roastId: string | null;
}

const startOf = (source: PlanSource): SheetStart => ({ kind: source.kind, rows: source.rows, roastId: source.roastId });

/** How many earlier roasts of other coffees show before "Show older"; this coffee's all show. */
const RECENT_ROASTS = 3;

function PlanEditor({
  objectives, lot,
  profiles,
  roasts,
  roasters,
  roaster: initialRoaster,
  plan,
  grams: initialGrams,
  lotPicker,
}: {
  objectives: Map<string, string>;
  lot: Lot;
  profiles: readonly LotProfile[];
  /** Every finished roast, any lot, roaster or size: this lot's are offered first. */
  roasts: readonly RoastSummary[];
  roasters: readonly Roaster[];
  /** The roaster the plan starts on; a start picked later can move it to another. */
  roaster: Roaster;
  plan: Plan | null;
  grams: number | null;
  /** Shown above Start from while the plan is new. */
  lotPicker: ReactNode;
}) {
  const navigate = useNavigate();
  const firstSource = (grams: number | null) => (grams === null ? null : planSources(initialRoaster, grams, profiles)[0]!);
  const [grams, setGrams] = useState(initialGrams);
  const [roasterId, setRoasterId] = useState(initialRoaster.id);
  const roaster = roasters.find((r) => r.id === roasterId) ?? initialRoaster;
  const [start, setStart] = useState<SheetStart>(() =>
    plan ? { kind: plan.sourceKind, rows: plan.sourceRows, roastId: plan.sourceRoastId } : startOf(firstSource(initialGrams) ?? planSources(initialRoaster, 0, [])[0]!),
  );
  const [rows, setRows] = useState<RunSheetRow[]>(() => plan?.rows ?? start.rows);
  const [chargeText, setChargeText] = useState(() => {
    const charge = plan ? plan.chargeC : (firstSource(initialGrams)?.chargeC ?? null);
    return charge === null ? "" : String(charge);
  });
  const [dayText, setDayText] = useState(() => formatDay(plan?.plannedFor ?? today()));
  const [invalid, setInvalid] = useState<readonly ("charge" | "day")[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState<string | null>(null);
  const [allRoasts, setAllRoasts] = useState(false);

  const [sourceContext, setSourceContext] = useState<{ roasterId: string; grams: number } | null>(null);
  const selectedRoast = start.kind === "ROAST" ? roasts.find(r => r.id === start.roastId) : null;
  const differentMachine = !!selectedRoast && selectedRoast.roasterId !== roasterId;
  const [manual, setManual] = useState(!!plan?.sheet || needsTypedSheet(rows));
  const typed = manual || needsTypedSheet(rows);
  const [view, setView] = useState(false);
  const [slot, setSlot] = useState(plan?.sheet?.slotId ?? "");
  const [weight, setWeight] = useState(grams == null ? "" : String(grams));
  const [notes, setNotes] = useState(plan?.sheet?.notes ?? "");
  const [experimental, setExperimental] = useState(plan?.sheet?.experimental ?? false);
  const [objectiveKey, setObjectiveKey] = useState(plan?.sheet?.objective?.key ?? "");
  const [newKey] = useState(() => crypto.randomUUID());
  const [label, setLabel] = useState(plan?.sheet?.objective?.label ?? "");
  const [limit, setLimit] = useState(plan?.sheet?.maxDropC?.toString() ?? "");
  const selectedSlot = roaster.sizes.find(s => s.slotId === slot);
  const [reviewed, setReviewed] = useState(false);
  const stale = plan?.sheet && plan.sheet.configRevision !== roaster.configRevision;
  const validation = validateManualSheet(roaster, rows, parseCharge(chargeText) ?? null, parseCharge(limit) ?? null);
  const recorded = plan !== null && plan.roastId !== null;
  const canEdit = useCanEdit();
  const locked = recorded || !canEdit;
  const columns = columnsOf(roaster.controls);
  const starts = planStarts(roasters, profiles);
  const previous = roastSources(roasts, lot.id);
  const ownRoasts = previous.filter((r) => r.thisLot);
  const otherRoasts = previous.filter((r) => !r.thisLot);
  const shownOthers = allRoasts ? otherRoasts : otherRoasts.slice(0, RECENT_ROASTS);
  const blank = planSources(roaster, 0, [])[0]!;
  const isStart = (source: PlanStart) => start.kind === source.kind && roasterId === source.roasterId && grams === source.grams;
  const word = sourceWord(start.kind, roasts.find((r) => r.id === start.roastId)?.number);
  const diff = word === null ? null : diffRunSheet(start.rows, rows, columns);
  const day = parseDay(dayText);

  /** A profile, machine default or blank sheet: its steps and charge, and for the first two its roaster and batch size. */
  const pick = (source: PlanSource | PlanStart) => {
    setSourceContext(null);
    setStart(startOf(source));
    if (needsTypedSheet(source.rows)) setManual(true);
    setRows(source.rows);
    setChargeText(source.chargeC === null ? "" : String(source.chargeC));
    if ("roasterId" in source) {
      setRoasterId(source.roasterId);
      setGrams(source.grams);
      setWeight(String(source.grams));
      setSlot("");
      setReviewed(false);
    }
  };

  /** The roast as it was roasted, fetched when picked: its steps, charge, roaster and batch size. */
  const pickRoast = async (source: RoastSource) => {
    setFetching(source.roastId);
    try {
      const record = await api.roastRecord(source.roastId);
      const sheet = record.rows.map(({ why: _why, ...row }) => row);
      if (sheet.length === 0) return setError(`${source.number} has no run sheet to start from.`);
      setError(null);
      setStart({ kind: "ROAST", rows: sheet, roastId: source.roastId });
      if (record.sheet || needsTypedSheet(sheet)) setManual(true);
      setRows(sheet);
      setChargeText(record.chargeC === null ? "" : String(record.chargeC));
      setSourceContext(record.roasterId && record.chargeGrams && roasters.some(r => r.id === record.roasterId)
        ? { roasterId: record.roasterId, grams: record.chargeGrams } : null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setFetching(null);
    }
  };

  const save = async () => {
    if (differentMachine) return setError("Choose the source roaster and size or select a sheet for this roaster.");
    const chargeC = parseCharge(chargeText);
    const bad = [...(chargeC === undefined ? ["charge" as const] : []), ...(day === undefined ? ["day" as const] : [])];
    if (bad.length > 0 || grams === null) return setInvalid(bad);
    if (typed && (validation.errors.length || (slot && !selectedSlot) || parseCharge(limit) === undefined ||
        (stale && !reviewed) || (objectiveKey && !label.trim()))) return setError("Review the manual sheet, slot and objective before saving.");
    const fields: PlanFields = {
      sheet: typed ? {
        version: 2, slotId: slot || null, objective: objectiveKey ? { key: objectiveKey, label: label.trim() } : null,
        notes, maxDropC: parseCharge(limit) ?? null, experimental, configRevision: roaster.configRevision ?? 0,
      } : undefined,
      lotId: lot.id, roasterId: roaster.id, grams, plannedFor: day ?? null, sourceKind: start.kind,
      sourceRoastId: start.roastId, sourceRows: start.rows, chargeC: chargeC ?? null, rows,
    };
    setSaving(true);
    try {
      const saved = plan === null ? await api.createPlan(fields) : await api.savePlan(plan.id, { ...fields, revision: plan.revision });
      void navigate({ to: "/green-lots/$lotId", params: { lotId: saved.lotId } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  };

  return (
    <>
      <PageBand
        above={<Link to="/green-lots/$lotId" params={{ lotId: lot.id }} className="lbl">{lotTitle(lot)} /</Link>}
        title={grams === null ? "Plan" : `Plan · ${grams} g`}
        below={`${roaster.name} · for ${day ? formatDay(day) : dayText}`}
        actions={
          locked ? undefined : (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
              <button type="button" className="btn" disabled={saving || grams === null} onClick={() => void save()}>Save plan</button>
              <span style={{ fontSize: 13, color: "var(--muted)" }}>Choose this plan when you record the roast.</span>
            </div>
          )
        }
      />
      {plan && <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button className="btn2" onClick={() => setView(true)}>View sheet</button>
        <small>Saved revision {plan.revision ?? 0} · Save edits before printing.</small>
      </div>}
      {view && plan && <CompactSheet plan={plan} lot={lotTitle(lot)} roaster={roaster} close={() => setView(false)} />}
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}
      {recorded ? <p style={helperStyle}>This plan is locked. Its roast is recorded.</p> : null}
      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div className="card" style={{ flex: "999 1 620px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
            <h2 style={h2Style}>Run sheet</h2>
            <span style={{ fontSize: 14, color: "var(--muted)" }}><strong>Targets</strong> · Use FC+ times (e.g. FC+0:20) to follow the real first crack.</span>
          </div>
          {!locked && !typed && <button type="button" className="btn2" onClick={() => setManual(true)}>Edit BT and event triggers</button>}
          {typed && !locked && <>
            <div className="cue-grid">
              <label>Calibration slot<select className="in" value={slot} onChange={e => {
                const size = roaster.sizes.find(s => s.slotId === e.target.value);
                setSlot(e.target.value);
                if (size) { setGrams(size.grams); setWeight(String(size.grams)); }
              }}>
                <option value="">Unassigned</option>
                {slot && !selectedSlot && <option value={slot}>Removed slot · choose again</option>}
                {roaster.sizes.map(s => <option key={s.slotId} value={s.slotId}>{s.grams} g</option>)}
              </select></label>
              <label>Intended grams<input type="number" className="in" step="0.01" min="0.01" value={weight}
                onChange={e => { setWeight(e.target.value); setGrams(e.target.valueAsNumber > 0 ? e.target.valueAsNumber : null); }} /></label>
              {selectedSlot && selectedSlot.grams !== grams && <small>Intended weight differs from the selected {selectedSlot.grams} g slot.</small>}
              <label>Hard drop limit · °C<input type="number" className="in" step="any" value={limit} onChange={e => setLimit(e.target.value)} /></label>
            </div>
            <div className="cue-grid">
              <label>Objective<select className="in" value={objectiveKey} onChange={e => {
                setObjectiveKey(e.target.value); setLabel(objectives.get(e.target.value) ?? "");
              }}>
                <option value="">Unspecified</option>
                {Array.from(objectives, ([key, title]) => <option key={key} value={key}>{title}</option>)}
                <option value={newKey}>New objective</option>
              </select></label>
              {objectiveKey && <label>Objective label<input className="in" value={label} onChange={e => setLabel(e.target.value)} /></label>}
            </div>
            <label><input type="checkbox" checked={experimental} onChange={e => setExperimental(e.target.checked)} /> Experimental plan</label>
            <label>Sheet notes<textarea className="in" rows={3} style={{ height: "auto", padding: 12 }} value={notes}
              placeholder="Optional instructions for the phone and printed sheet" onChange={e => setNotes(e.target.value)} /></label>
            {stale && <label><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />
              I reviewed this sheet against the changed controller configuration.</label>}
            <div aria-live="polite"><strong>{validation.status} · {roaster.btProbe ?? "BT probe unverified"}</strong>
              {[...validation.errors, ...validation.review].map((line, i) => <div key={i} style={validation.errors.includes(line) ? errorStyle : helperStyle}>{line}</div>)}
            </div>
          </>}
          <RunSheetTable manual={typed} probe={roaster.btProbe} columns={columns} rows={rows} onChange={locked ? undefined : setRows} diffs={diff?.rows} catalogue />
        </div>
        {locked ? null : (
          <aside style={{ flex: "1 1 300px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 24 }}>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {lotPicker}
              {sourceContext && (sourceContext.roasterId !== roasterId || sourceContext.grams !== grams) &&
                <button type="button" className="btn2" onClick={() => {
                  setRoasterId(sourceContext.roasterId);
                  setGrams(sourceContext.grams);
                  setWeight(String(sourceContext.grams));
                  setSlot("");
                  setReviewed(false);
                }}>Use source roaster and size</button>}
              <span className="lbl">Start from</span>
              <p style={{ ...helperStyle, margin: 0 }}>Earlier roasts supply steps and charge. Use the source roaster and size only when you choose to.</p>
              {differentMachine && <p style={helperStyle}>This sheet uses a different roaster. Check its controls before use.</p>}
              {selectedRoast && !reviewedSheet(selectedRoast.evidence) &&
                <p style={helperStyle}>Execution unverified. Review these settings before using them as a target.</p>}
              <div role="radiogroup" aria-label="Start from" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {starts.filter((source) => source.kind === "PROFILE").map((source) => (
                  <SourceButton key={`${source.roasterId}:${source.grams}`} on={isStart(source)} label={source.label} detail={source.detail} onPick={() => pick(source)} />
                ))}
                {ownRoasts.length + shownOthers.length > 0 ? <span className="lbl" style={{ marginTop: 6 }}>Earlier roasts</span> : null}
                {[...ownRoasts, ...shownOthers].map((source) => (
                  <SourceButton key={source.roastId} on={start.kind === "ROAST" && start.roastId === source.roastId} label={source.label}
                    detail={fetching === source.roastId ? "Loading…" : source.detail} onPick={() => void pickRoast(source)} />
                ))}
                {otherRoasts.length > shownOthers.length ? (
                  <button type="button" className="chip" style={{ alignSelf: "flex-start" }} onClick={() => setAllRoasts(true)}>
                    Show {otherRoasts.length - shownOthers.length} older
                  </button>
                ) : null}
                <span className="lbl" style={{ marginTop: 6 }}>Or start with</span>
                {starts.filter((source) => source.kind === "DEFAULT").map((source) => (
                  <SourceButton key={`${source.roasterId}:${source.grams}`} on={isStart(source)} label={source.label} detail={source.detail} onPick={() => pick(source)} />
                ))}
                <SourceButton on={start.kind === "BLANK"} label={blank.label} detail={blank.detail} onPick={() => pick(blank)} />
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl">Charge °C</span>
                <input className="in" inputMode="decimal" value={chargeText} aria-invalid={invalid.includes("charge") || undefined}
                  onChange={(event) => { setChargeText(event.target.value); setInvalid((l) => l.filter((f) => f !== "charge")); }}
                  style={{ fontSize: 22, height: 52, fontWeight: 500, ...(invalid.includes("charge") ? { borderColor: "var(--error)" } : {}) }} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl">Roast day</span>
                <input className="in" value={dayText} aria-invalid={invalid.includes("day") || undefined}
                  onChange={(event) => { setDayText(event.target.value); setInvalid((l) => l.filter((f) => f !== "day")); }}
                  style={invalid.includes("day") ? { borderColor: "var(--error)" } : undefined} />
              </label>
            </div>
            {diff === null || word === null ? null : (
              <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                  <span style={{ fontSize: 48, lineHeight: 0.9, fontWeight: 500, letterSpacing: "-.04em" }}>{diff.changes.length}</span>
                  <span style={{ fontSize: 15, fontWeight: 500 }}>{changeCountLine(diff.changes.length, word).slice(String(diff.changes.length).length + 1)}</span>
                </div>
                {diff.changes.length === 0 ? null : (
                  <ul style={{ margin: 0, padding: 0, listStyle: "none", fontSize: 14, lineHeight: 1.5, display: "flex", flexDirection: "column", gap: 4 }}>
                    {changeLines(diff.changes, columns, word).map((line, index) => (
                      <li key={index} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span aria-hidden="true" className="chg" style={{ width: 9, height: 9, outline: "1px solid var(--ink)", flexShrink: 0 }} />
                        {line}
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" className="btn2" style={{ alignSelf: "flex-start", height: 44 }} disabled={diff.changes.length === 0} onClick={() => setRows(start.rows)}>
                  Reset changes
                </button>
              </div>
            )}
          </aside>
        )}
      </section>
    </>
  );
}

function SourceButton({ on, label, detail, onPick }: { on: boolean; label: string; detail: string | null; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} style={sourceStyle(on)}>
      {detail === null ? label : (
        <>
          <span style={{ fontWeight: 500 }}>{label}</span>
          <span style={on ? { fontSize: 12, opacity: 0.75 } : { fontSize: 12, color: "var(--muted)" }}>{detail}</span>
        </>
      )}
    </button>
  );
}

const sourceStyle = (on: boolean): CSSProperties => ({
  minHeight: 52, padding: "8px 14px", border: 0, borderRadius: 3, textAlign: "left", fontSize: 15, cursor: "pointer",
  display: "flex", flexDirection: "column", justifyContent: "center", gap: 2,
  background: on ? "var(--ink-text)" : "var(--line-soft)", color: on ? "var(--paper)" : "var(--ink-text)",
});
