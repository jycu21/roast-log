import { useState, type CSSProperties, type ReactNode } from "react";
import { Link, redirect, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { Lot, LotProfile, Plan, PlanFields, RoastSummary, Roaster, RunSheetRow } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { RoasterChip } from "../../../shared/roaster/roaster-chip";
import { ChipSelect } from "../../../shared/ui/poster/chip-select";
import { LoadFailed, PageBand, errorStyle, h2Style, helperStyle } from "../../../shared/ui/poster/page";
import { RunSheetTable, blankRow, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { changeCountLine, changeLines, diffRunSheet } from "../../../entities/run-sheet/run-sheet";
import { formatDay, lotTitle, parseDay } from "../../../entities/roast-log/display";
import { parseCharge, planSources, roastSources, sourceWord, startingGrams, type PlanSource, type PlanSourceKind, type RoastSource } from "../lib/plan";
import { localDay } from "../../../shared/lib/local-day";

export type PlanTarget =
  | { kind: "new"; lotId: string; grams?: number; roasterId?: string }
  | { kind: "edit"; planId: string };

const today = () => localDay(new Date());

const loadPlan = (target: PlanTarget) => async () => {
  const plan = target.kind === "edit" ? await api.plan(target.planId) : null;
  const lotId = plan?.lotId ?? (target.kind === "new" ? target.lotId : "");
  const [lot, profiles, lots, roasts] = await Promise.all([
    api.greenLot(lotId),
    api.lotProfiles(lotId),
    plan === null ? api.greenLots().then((list) => list.lots) : [],
    api.roastRecords({ lotId }),
  ]);
  return { plan, lot, profiles, lots, roasts };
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
  const [picked, setPicked] = useState<string | null>(null);
  const navigate = useNavigate();

  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state === "failed") return null;
  const { plan, lot, profiles, lots, roasts } = resource.data;
  const roasterId = plan?.roasterId ?? picked ?? (target.kind === "new" ? target.roasterId : undefined) ?? current?.id;
  const roaster = roasters.data.find((r) => r.id === roasterId);
  if (roaster === undefined) return null;
  const asked = target.kind === "new" && picked === null ? target.grams : undefined;
  const grams = plan?.grams ?? asked ?? startingGrams(roaster, profiles);
  return (
    <PlanEditor key={`${spec.key}:${roaster.id}`} lot={lot} profiles={profiles} roasts={roasts} roaster={roaster} plan={plan} grams={grams}
      roasterPicker={plan === null ? (
        <>
          <ChipSelect label="Lot" value={lot.id} options={lots.map((l) => [l.id, lotTitle(l)] as const)} picked
            onChange={(lotId) => void navigate({ to: "/plans/new", search: { lotId, roasterId: roaster.id }, replace: true })} />
          <RoasterChip value={roaster.id} onPick={setPicked} />
        </>
      ) : null} />
  );
}

interface SheetStart {
  kind: PlanSourceKind | "ROAST";
  rows: RunSheetRow[];
  roastId: string | null;
}

const startOf = (source: PlanSource): SheetStart => ({ kind: source.kind, rows: source.rows, roastId: source.roastId });

/** How many earlier roasts show before "Show older". */
const RECENT_ROASTS = 3;

function PlanEditor({
  lot,
  profiles,
  roasts,
  roaster,
  plan,
  grams: initialGrams,
  roasterPicker,
}: {
  lot: Lot;
  profiles: readonly LotProfile[];
  /** This lot's finished roasts, any roaster or size; the ones on this roaster are offered. */
  roasts: readonly RoastSummary[];
  roaster: Roaster;
  plan: Plan | null;
  grams: number | null;
  /** Shown above the batch sizes while the plan is new. */
  roasterPicker: ReactNode;
}) {
  const navigate = useNavigate();
  const firstSource = (grams: number | null) => (grams === null ? null : planSources(roaster, grams, profiles)[0]!);
  const [grams, setGrams] = useState(initialGrams);
  const [start, setStart] = useState<SheetStart>(() =>
    plan ? { kind: plan.sourceKind, rows: plan.sourceRows, roastId: plan.sourceRoastId } : startOf(firstSource(initialGrams) ?? planSources(roaster, 0, [])[0]!),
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

  const locked = plan !== null && plan.roastId !== null;
  const columns = columnsOf(roaster.controls);
  const sources = grams === null ? [] : planSources(roaster, grams, profiles);
  const previous = roastSources(roasts, roaster.id);
  const shownRoasts = allRoasts ? previous : previous.slice(0, RECENT_ROASTS);
  const word = sourceWord(start.kind, roasts.find((r) => r.id === start.roastId)?.number);
  const diff = word === null ? null : diffRunSheet(start.rows, rows, columns);
  const day = parseDay(dayText);

  const pick = (source: PlanSource) => {
    setStart(startOf(source));
    setRows(source.rows);
    setChargeText(source.chargeC === null ? "" : String(source.chargeC));
  };

  /** The roast's sheet as it was roasted, and its charge, fetched when picked. */
  const pickRoast = async (source: RoastSource) => {
    setFetching(source.roastId);
    try {
      const record = await api.roastRecord(source.roastId);
      const sheet = record.rows.map(({ why: _why, ...row }) => row);
      if (sheet.length === 0) return setError(`${source.number} has no run sheet to start from.`);
      setError(null);
      setStart({ kind: "ROAST", rows: sheet, roastId: source.roastId });
      setRows(sheet);
      setChargeText(record.chargeC === null ? "" : String(record.chargeC));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setFetching(null);
    }
  };

  const pickSize = (next: number) => {
    setGrams(next);
    pick(planSources(roaster, next, profiles)[0]!);
  };

  const save = async () => {
    const chargeC = parseCharge(chargeText);
    const bad = [...(chargeC === undefined ? ["charge" as const] : []), ...(day === undefined ? ["day" as const] : [])];
    if (bad.length > 0 || grams === null) return setInvalid(bad);
    const fields: PlanFields = {
      lotId: lot.id, roasterId: roaster.id, grams, plannedFor: day ?? null, sourceKind: start.kind,
      sourceRoastId: start.roastId, sourceRows: start.rows, chargeC: chargeC ?? null, rows,
    };
    setSaving(true);
    try {
      const saved = plan === null ? await api.createPlan(fields) : await api.savePlan(plan.id, fields);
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
              <span style={{ fontSize: 13, color: "var(--muted)" }}>The next roast you record from this lot uses this plan.</span>
            </div>
          )
        }
      />
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}
      {locked ? <p style={helperStyle}>This plan is locked. Its roast is recorded.</p> : null}
      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div className="card" style={{ flex: "999 1 620px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
            <h2 style={h2Style}>Run sheet</h2>
            <span style={{ fontSize: 14, color: "var(--muted)" }}>Use FC+ times (e.g. FC+0:20) to follow the real first crack.</span>
          </div>
          <RunSheetTable columns={columns} rows={rows} onChange={locked ? undefined : setRows} diffs={diff?.rows} catalogue />
          {locked ? null : (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn2"
                style={{ height: 44 }}
                onClick={() => setRows((list) => [...list, blankRow(columns, list.at(-1)?.time ?? { kind: "CLOCK", seconds: 0 })])}
              >
                Add step
              </button>
              <span style={{ fontSize: 13, color: "var(--muted)" }}>Leave blank to hold the previous setting.</span>
            </div>
          )}
        </div>
        {locked ? null : (
          <aside style={{ flex: "1 1 300px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 24 }}>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {roasterPicker}
              {roaster.sizes.length > 1 ? (
                <>
                  <span className="lbl">Batch</span>
                  <div role="radiogroup" aria-label="Batch" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {roaster.sizes.map((size) => (
                      <button key={size.grams} type="button" role="radio" aria-checked={size.grams === grams} className="chip"
                        onClick={() => pickSize(size.grams)}
                        style={size.grams === grams ? { background: "var(--ink-text)", color: "var(--paper)" } : undefined}>
                        {size.grams} g
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
              <span className="lbl">Start from</span>
              <div role="radiogroup" aria-label="Start from" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {sources.filter((source) => source.kind === "PROFILE").map((source) => (
                  <SourceButton key={source.kind} on={start.kind === source.kind} label={source.label} detail={source.detail} onPick={() => pick(source)} />
                ))}
                {shownRoasts.map((source) => (
                  <SourceButton key={source.roastId} on={start.kind === "ROAST" && start.roastId === source.roastId} label={source.label}
                    detail={fetching === source.roastId ? "Loading…" : source.detail} onPick={() => void pickRoast(source)} />
                ))}
                {previous.length > shownRoasts.length ? (
                  <button type="button" className="chip" style={{ alignSelf: "flex-start" }} onClick={() => setAllRoasts(true)}>
                    Show {previous.length - shownRoasts.length} older
                  </button>
                ) : null}
                {sources.filter((source) => source.kind !== "PROFILE").map((source) => (
                  <SourceButton key={source.kind} on={start.kind === source.kind} label={source.label} detail={source.detail} onPick={() => pick(source)} />
                ))}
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
