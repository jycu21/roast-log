import { RoastCurve } from "../../../entities/roast-log/roast-curve";
import { reviewedSheet } from "../../../entities/run-sheet/execution";
import { useState, type CSSProperties } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { RoastRecord, RoastSummary, Roaster, RunSheetRow } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { LoadFailed, PageBand, errorStyle, h2Style } from "../../../shared/ui/poster/page";
import { diffRunSheet, formatSheetTime, milestoneOf, whyLine } from "../../../entities/run-sheet/run-sheet";
import { RunSheetTable, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { dtrFraction, restDays, weightLossFraction } from "../../../entities/roast-log/maths";
import { BLANK, clockText, formatDay, lossText, percentText, scoreText, weightLossText } from "../../../entities/roast-log/display";
import { btSchedule, chartEnd, cuppedLine, lastStepSeconds, unplacedSteps, deviations, phaseLabel, phases, tastingChips } from "../lib/roast";
import { SettingsByBtChart } from "../../../entities/run-sheet/settings-by-bt-chart";
import { DeleteRoast } from "../../../shared/ui/poster/delete-roast";
import { ExpandablePhoto } from "../../../shared/ui/poster/expandable-photo";
import { useCanEdit } from "../../../shared/session/can-edit";
import { TrialComparison } from "./trial-comparison";
import { sameBatch as inBatch, compatible } from "../../../entities/run-sheet/trial";
import { SettingsChart } from "./settings-chart";
import { UseAsTable } from "./use-as-table";
import { RelatedRoasts, TargetVsActual } from "./targets-section";
import { lineRoasts } from "../../../entities/run-sheet/targets";

const load = (roastId: string) => async () => {
  const roast = await api.roastRecord(roastId);
  const lotRoasts = await api.roastRecords({ lotId: roast.lotId });
  const near = await Promise.all(lineRoasts(roast, lotRoasts).filter((r) => r.id !== roast.id).map((r) => api.roastRecord(r.id)));
  return { roast, lotRoasts, near };
};

const PHASE_COLOUR = { Drying: "var(--phase-drying)", Maillard: "var(--phase-maillard)", Dev: "var(--phase-development)" } as const;
const muted: CSSProperties = { fontSize: 13, color: "var(--muted)" };

export const roastResource = (roastId: string) =>
  ({ key: `roast:${roastId}`, load: load(roastId) }) satisfies ResourceSpec<unknown>;

export function RoastPage({ roastId }: { roastId: string }) {
  const spec = roastResource(roastId);
  const { resource, reload, replace } = useResource(spec.load, spec.key);
  const { roasters, byId } = useCurrentRoaster();
  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state === "failed") return null;
  const roaster = byId(resource.data.roast.roasterId) ?? null;
  return (
    <RoastView
      key={roastId}
      roast={resource.data.roast}
      lotRoasts={resource.data.lotRoasts}
      near={resource.data.near}
      roaster={roaster}
      onSaved={(roast) => replace({ ...resource.data, roast })}
    />
  );
}

function RoastView({
  roast,
  lotRoasts,
  near,
  roaster,
  onSaved,
}: {
  roast: RoastRecord;
  lotRoasts: readonly RoastSummary[];
  /** The other roasts of this coffee on this roaster at this batch size, with their steps. */
  near: readonly RoastRecord[];
  roaster: Roaster | null;
  onSaved: (roast: RoastRecord) => void;
}) {
  const controls = roast.sheet?.machine?.controls ?? roaster?.controls ?? [];
  const columns = columnsOf(controls);
  const [nextRoast, setNextRoast] = useState(roast.nextRoast ?? "");
  const canEdit = useCanEdit();
  const [compared, setCompared] = useState<Record<string, RoastRecord>>({});
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const run = async (work: () => Promise<RoastRecord>) => {
    try {
      setError(null);
      onSaved(await work());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const saveNext = (text: string) => {
    setNextRoast(text);
    void run(() => api.saveNextRoast(roast.id, text));
  };

  const toggleCompare = async (other: RoastSummary, on: boolean) => {
    if (!on) return setCompared(({ [other.id]: _gone, ...rest }) => rest);
    const record = await api.roastRecord(other.id);
    setCompared((current) => ({ ...current, [other.id]: record }));
  };

  const cupping = roast.cupping;
  const parts = phases(roast.dryEndSeconds, roast.firstCrackSeconds, roast.dropSeconds);
  const evidence = roast.evidence;
  const complete = reviewedSheet(evidence) && roast.rows.length > 0;
  const changes = complete ? deviations(roast, columns) : [];
  const target = (mark: "DRY_END" | "FIRST_CRACK" | "DROP") => {
    const row = roast.sourceRows.find(r => milestoneOf(r) === mark);
    if (!row) return null;
    const goals = [row.targetSeconds == null ? null : clockText(row.targetSeconds),
      row.targetC == null ? null : `${row.targetC} °C`].filter(Boolean);
    return `Target ${goals.join(" · ") || formatSheetTime(row.time)}`;
  };
  const bt = (value?: number | null) => value == null ? BLANK : `${Number(value.toFixed(2))} °C`;
  const readings = (keys: string[]) => keys.some(k => evidence?.states[k] === "ESTIMATED") ? "Rough" :
    keys.every(k => evidence?.states[k] === "CONFIRMED") ? "Exact" : "Not checked";
  const planned = roast.sourceKind === null || roast.sourceKind === "BLANK" ? null : roast.sourceRows;
  // A roast saved without its drop time still charts to its last step, with half a minute to spare.
  const pastLast = (rows: readonly RunSheetRow[], firstCrack: number | null) => {
    const last = lastStepSeconds(rows, firstCrack);
    return last === null ? null : last + 30;
  };
  const overlays = Object.values(compared).filter(r => compatible(roast, r) && reviewedSheet(r.evidence));
  const end = chartEnd([
    roast.dropSeconds, pastLast(roast.rows, roast.firstCrackSeconds), pastLast(planned ?? [], roast.firstCrackSeconds),
    ...overlays.flatMap((r) => [r.dropSeconds, pastLast(r.rows, r.firstCrackSeconds)]),
  ]);
  const unplaced = unplacedSteps(roast.rows, roast.firstCrackSeconds) + unplacedSteps(planned ?? [], roast.firstCrackSeconds)
    + overlays.reduce((total, r) => total + unplacedSteps(r.rows, r.firstCrackSeconds), 0);
  // Steps that start at a BT can't sit on a time line, but they can sit on a BT line.
  const byBt = unplaced > 0 ? btSchedule(roast.rows, controls.map((c) => c.id)) : null;
  // Along BT the phases sit in the chart, edged by the BTs of dry end, first crack and drop; without all three they stay a bar over time.
  const btPhases = parts.length === 3 && roast.dryEndTempC != null && roast.firstCrackTempC != null && roast.dropTempC != null
    && roast.dryEndTempC < roast.firstCrackTempC && roast.firstCrackTempC < roast.dropTempC;
  const development = roast.dropSeconds != null && roast.firstCrackSeconds != null && roast.dropTempC != null && roast.firstCrackTempC != null &&
    roast.dropSeconds > roast.firstCrackSeconds
    ? ` Development ${clockText(roast.dropSeconds - roast.firstCrackSeconds)} · BT rose ${bt(roast.dropTempC - roast.firstCrackTempC)} from first crack to drop.` : "";
  const sheetDiff = !complete || roast.sourceKind === null || roast.sourceKind === "BLANK"
    ? null : diffRunSheet(roast.sourceRows, roast.rows, columns, { firstCrackSeconds: roast.firstCrackSeconds });
  const sameBatch = lotRoasts.filter(r => inBatch(roast, r));
  const planSearch = { lotId: roast.lotId, ...(roast.chargeGrams === null ? {} : { grams: roast.chargeGrams }), ...(roast.roasterId === null ? {} : { roasterId: roast.roasterId }) };
  const profileButton = (primary: boolean) => (
    <ProfileSave roast={roast} primary={primary} save={(name) => run(() => api.saveAsProfile(roast.id, name))} />
  );

  return (
    <>
      <PageBand
        above={<Link to="/" className="lbl">Roast log /</Link>}
        title={roast.number}
        below={[roast.lotTitle, roast.roasterName, roast.chargeGrams === null ? null : `${roast.chargeGrams} g`, formatDay(roast.roastDate)].filter(Boolean).join(" · ")}
        actions={
          <>
            <Link to="/roasts/$roastId/record" params={{ roastId: roast.id }} className="btn2">Edit roast</Link>
            {canEdit && profileButton(false)}
            {canEdit && <UseAsTable roast={roast} roaster={roaster} />}
            <Link to="/plans/new" search={planSearch} className="btn">Plan next roast</Link>
          </>
        }
      />
      <ProfileName roast={roast} canEdit={canEdit} save={(name) => run(() => api.saveProfileName(roast.id, name))} />
      {roast.sheet && <small>{roast.sheet.objective?.label ?? "No goal"} · {roast.sheet.nominalGrams == null
        ? "No batch size" : `${roast.sheet.nominalGrams} g batch size`}{roast.sheet.experimental ? " · Test roast" : ""}</small>}
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}

      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "stretch" }}>
        <div style={{ flex: "3 1 520px", minWidth: 0, background: "var(--card)", padding: 14, boxSizing: "border-box" }}>
          <RoastCurve roast={roast}>
            {roast.photoId === null ? (
              <div style={{ aspectRatio: "4 / 3", background: "var(--line-soft)", display: "flex", alignItems: "center", justifyContent: "center", ...muted }}>
                <Link to="/roasts/$roastId/record" params={{ roastId: roast.id }}>Roaster screen at drop</Link>
              </div>
            ) : (
              <ExpandablePhoto url={`/api/attachments/${encodeURIComponent(roast.photoId)}/content`} alt="Roaster screen at drop" />
            )}
          </RoastCurve>
        </div>
        <div style={{ flex: "2 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div className={cupping === null && roast.skipCupping ? "card" : "grain"}
            style={cupping === null && roast.skipCupping
              ? { background: "var(--card)", border: "1px solid var(--line)", color: "var(--ink)", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 18 }
              : { background: "var(--green-light)", color: "var(--ink)", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 20, fontWeight: 600 }}>TASTING NOTES</span>
                <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".05em" }}>
                  {cupping === null
                    ? (roast.skipCupping ? "SKIPPED FOR CUPPING" : "NOT CUPPED YET")
                    : cuppedLine(cupping.cuppedOn, restDays(roast.roastDate, cupping.cuppedOn)).toUpperCase()}
                </span>
              </div>
              <Link to="/cupping/new" search={{ roast: roast.id }}
                style={{ color: "var(--ink)", fontSize: 13, fontWeight: 500, borderBottom: "1px solid rgba(22,21,18,.45)" }}>
                Open cupping
              </Link>
            </div>
            {cupping === null && canEdit ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                <span style={{ fontSize: 13, color: roast.skipCupping ? "var(--muted)" : "var(--ink)" }}>
                  {roast.skipCupping ? "Hidden from the cupping queue and cupping table." : "Waiting in the cupping queue."}
                </span>
                <button type="button"
                  onClick={() => void run(() => api.saveCuppingQueue(roast.id, !roast.skipCupping, roast.revision ?? 0))}
                  style={{ height: 36, padding: "0 14px", borderRadius: 3, border: "1px solid rgba(22,21,18,.45)", background: "transparent", color: "var(--ink)", fontFamily: "inherit", fontSize: 13, fontWeight: 500, cursor: "pointer" }}>
                  {roast.skipCupping ? "Add back to cupping queue" : "Skip cupping"}
                </button>
              </div>
            ) : null}
            {roast.earlierCuppings.length === 0 ? null : (
              <ul aria-label="Earlier cuppings" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                {roast.earlierCuppings.map((c) => (
                  <li key={c.cuppedOn}>Earlier: {cuppedLine(c.cuppedOn, c.restDays)} · {scoreText(c.score)}</li>
                ))}
              </ul>
            )}
            {cupping === null ? null : (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
                  <span style={{ fontSize: 96, lineHeight: 0.8, fontWeight: 500, letterSpacing: "-.05em" }}>{scoreText(cupping.score)}</span>
                  <span style={{ fontSize: 12, fontWeight: 500, letterSpacing: ".05em", textAlign: "right" }}>SCA<br />SCORE</span>
                </div>
                {cupping.overallImpression.trim() === "" ? null : (
                  <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, fontWeight: 500 }}>{cupping.overallImpression}</p>
                )}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {tastingChips(cupping).map((chip) => (
                    <span key={chip} style={{ padding: "6px 12px", border: "1px solid rgba(22,21,18,.45)", borderRadius: 999, fontSize: 12 }}>{chip}</span>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="card" style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 14 }}>
            <span className="lbl" style={{ gridColumn: "span 3" }}>Results</span>
            <Result label="Dry end" value={clockText(roast.dryEndSeconds)} note={target("DRY_END")} />
            <Result label="First crack" value={clockText(roast.firstCrackSeconds)} note={target("FIRST_CRACK")} />
            <Result label="Drop" value={clockText(roast.dropSeconds)} note={target("DROP")} />
            <Result label="Actual charge BT" value={bt(roast.chargeC)}
              note={evidence?.plannedChargeC == null ? null : `Target ${bt(evidence.plannedChargeC)}`} />
            <Result label="Dry end BT" value={bt(roast.dryEndTempC)} note={roast.dryEndTempC == null ? null : readings(["dryEndTempC"])} />
            <Result label="First crack BT" value={bt(roast.firstCrackTempC)} note={roast.firstCrackTempC == null ? null : readings(["firstCrackTempC"])} />
            <Result label="Weight loss" value={weightLossText(roast.chargeGrams, roast.roastedGrams, roast.draft)}
              note={roast.chargeGrams === null || roast.roastedGrams === null ? null : `${roast.chargeGrams} → ${roast.roastedGrams} g`} />
            <Result label="Drop BT" value={bt(roast.dropTempC)} note={roast.dropTempC == null ? null : readings(["dropTempC"])} />
            <Result label="Agtron" value={`${roast.colour.bean ?? BLANK} / ${roast.colour.ground ?? BLANK}`} note="bean / ground" />
            <Result label="Turning point" value={clockText(roast.turningPointSeconds ?? null)} note={bt(roast.turningPointTempC)} />
            <Result label="Development" value={clockText(roast.dropSeconds != null && roast.firstCrackSeconds != null &&
              roast.dropSeconds > roast.firstCrackSeconds ? roast.dropSeconds - roast.firstCrackSeconds : null)}
              note={`DTR ${percentText(dtrFraction(roast.firstCrackSeconds, roast.dropSeconds), 2)}`} />
            <Result label="BT rise after FC" value={bt(roast.dropTempC == null || roast.firstCrackTempC == null ? null : roast.dropTempC - roast.firstCrackTempC)}
              note={roast.firstCrackTempC == null || roast.dropTempC == null ? null : readings(["firstCrackTempC", "dropTempC"])} />
            <small style={{ gridColumn: "span 3" }}>
              Weights {readings(["chargeGrams", "roastedGrams"]).toLowerCase()} · {complete ? "All settings known" : evidence?.mode === "PARTIAL" ? "Some settings known" : "Settings not known"}
              {evidence?.weightReview ? " · Check the plan weight" : ""}
              {roast.dryEndConflict ? " · Check the dry end time, it does not match an older marker" : ""}
            </small>
            {evidence?.observations.map((o, i) => <small key={i} style={{ gridColumn: "span 3" }}>
              {[controls.find(c => c.id === o.controlId)?.name ?? o.controlId, o.value, o.btC == null ? null : bt(o.btC),
                o.crossing?.toLowerCase(), o.seconds == null ? null : clockText(o.seconds), o.state === "CONFIRMED" ? "Exact" : "Rough", o.source].filter(v => v != null).join(" · ")}
            </small>)}
          </div>
        </div>
      </section>

      {controls.length === 0 ? null : (
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
            <h2 style={h2Style}>{byBt ? "Machine settings by BT" : "Machine settings over time"}</h2>
            {byBt ? null : <div style={{ display: "flex", gap: 16, alignItems: "center", ...muted }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeWidth="2.5" /></svg>{complete ? "Settings you followed" : "Settings not known"}
              </span>
              {planned === null ? null : (
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeWidth="1.5" strokeDasharray="4 3" /></svg>Plan (changes only)
                </span>
              )}
            </div>}
          </div>
          {/* Below 640 px the chart's labels get too small to read, so it scrolls sideways instead, like the tables. */}
          <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: 640, display: "flex", flexDirection: "column", gap: 16 }}>
          {parts.length === 0 || (byBt && btPhases) ? null : (
            <div style={{ display: "flex", height: 30, borderRadius: 2, overflow: "hidden", fontSize: 12, fontWeight: 500 }}>
              {parts.map((phase) => (
                // Each phase takes its share of the roast, but Dev is often only a few seconds, so it keeps room for its label.
                <div key={phase.name} style={{ flex: `${phase.share} 1 0`, minWidth: phase.name === "Dev" ? "max-content" : 0,
                  background: PHASE_COLOUR[phase.name], display: "flex", alignItems: "center",
                  ...(phase.name === "Dev" ? { padding: "0 8px", color: "var(--ink)", whiteSpace: "nowrap" } : { padding: "0 10px" }) }}>
                  {phaseLabel(phase)}
                </div>
              ))}
            </div>
          )}
          {byBt && <SettingsByBtChart controls={controls} steps={byBt} chargeC={roast.chargeC ?? null} phases={btPhases ? parts : []} moments={[
            { label: "TP", seconds: roast.turningPointSeconds ?? null, c: roast.turningPointTempC ?? null },
            { label: "DRY END", seconds: roast.dryEndSeconds ?? null, c: roast.dryEndTempC ?? null },
            { label: "FC", seconds: roast.firstCrackSeconds ?? null, c: roast.firstCrackTempC ?? null },
            { label: "DROP", seconds: roast.dropSeconds ?? null, c: roast.dropTempC ?? null },
          ]} />}
          {unplaced === 0 && <SettingsChart
            controls={controls}
            roast={roast}
            planned={planned}
            compared={overlays}
            milestones={roast}
            end={end}
          />}
          </div>
          </div>
          <p style={{ margin: 0, ...muted }}>
            {byBt ? `Along BT, not time.${development}` : unplaced > 0
              ? "No graph for this roast, as some steps start at a BT and the time it was reached isn't recorded. Steps you used below has the settings in order."
              : roast.curveCsvId ? "Power, fan and drum settings recorded by RoasTime."
              : "Times are from the plan unless you added the actual time. Each square is 30 s, with a darker line every minute. Heat squares are 10%. Air and Drum squares are one step."}
          </p>
        </section>
      )}

      {roast.rows.length === 0 ? null : (
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Steps you used</h2>
          <RunSheetTable columns={columns} rows={roast.rows} diffs={sheetDiff?.rows} catalogue />
        </section>
      )}

      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "stretch" }}>
        <div className="card" style={{ flex: "3 1 480px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Changes from the plan <sup style={{ fontSize: 12 }}>{changes.length}</sup></h2>
          {!complete && <small>To see every change, open Edit roast and answer Did you follow the plan.</small>}
          {changes.map((change, index) => (
            <div key={index} style={{ display: "flex", gap: 14, padding: "12px 0", borderTop: "1px solid var(--line)" }}>
              <span style={{ flexShrink: 0, minWidth: 88, fontWeight: 600, whiteSpace: "nowrap" }}>{change.time}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontWeight: 500 }}><span className="chg" style={{ padding: "1px 6px", borderRadius: 2 }}>{change.line}</span></span>
                {change.why.trim() === "" ? null : <span style={{ fontSize: 14, color: "var(--muted)" }}>{whyLine(change.why)}</span>}
              </div>
            </div>
          ))}
        </div>
        <div className="grain" style={{ flex: "2 1 320px", minWidth: 0, background: "var(--lime-soft)", padding: 22, display: "flex", flexDirection: "column", gap: 12, boxSizing: "border-box" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 22, fontWeight: 500 }}>Roast notes</span>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, whiteSpace: "pre-line" }}>{roast.notes.trim() === "" ? BLANK : roast.notes}</p>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 22, fontWeight: 500 }}>Next roast notes / changes</span>
            <textarea className="in" value={nextRoast} readOnly={!canEdit} onChange={(event) => setNextRoast(event.target.value)}
              onBlur={() => { if (canEdit && nextRoast !== (roast.nextRoast ?? "")) saveNext(nextRoast); }}
              style={{ height: 96, padding: 12, resize: "vertical", lineHeight: 1.5, background: "#F3F5DE" }} />
          </label>
          {canEdit && profileButton(true)}
        </div>
      </section>

      <TargetVsActual roast={roast} />
      <RelatedRoasts roast={roast} near={near} columns={columns} />

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
          <h2 style={h2Style}>This lot</h2>
          <span style={{ fontSize: 14, color: "var(--muted)" }}>
            Showing {[roast.roasterName, roast.sheet?.slotId ? "same batch size" : roast.chargeGrams === null ? null : `${roast.chargeGrams} g`].filter(Boolean).join(" · ")} roasts. Select roasts to compare.
          </span>
        </div>
        {!roast.sheet?.slotId && <small>No batch size set, so roasts of the same weight are shown to look at only. How consistent doesn't use them.</small>}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 680, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th className="th" style={{ width: 44 }}><span className="vh">Compare</span></th>
                {["Roast", "Actual g", "Actual charge BT", "FC", "Drop", "DTR", "Loss", "SCA", "Rested"].map((h) => <th key={h} className="th">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {sameBatch.map((other, index) => {
                const self = other.id === roast.id;
                const rest = restDays(other.roastDate, other.cuppedOn);
                return (
                  <tr key={other.id} style={self ? { backgroundColor: "var(--green-light)", color: "var(--ink)" } : index < sameBatch.length - 1 ? { borderBottom: "1px solid var(--line)" } : undefined}>
                    <td className="td">
                      <input type="checkbox" aria-label={`Compare ${other.number}`} checked={self || other.id in compared} aria-disabled={self || undefined}
                        onChange={(event) => { if (!self) void toggleCompare(other, event.target.checked); }}
                        style={{ width: 18, height: 18, accentColor: self ? "var(--ink-text)" : "var(--green-light)" }} />
                    </td>
                    <td className="td" style={{ fontWeight: 600 }}>
                      {self ? `${other.number} · this` : <Link to="/roasts/$roastId" params={{ roastId: other.id }}>{other.number}</Link>}
                    </td>
                    <td className="td">{other.chargeGrams ?? BLANK}</td>
                    <td className="td">{other.chargeC ?? BLANK}</td>
                    <td className="td">{clockText(other.firstCrackSeconds)}</td>
                    <td className="td">{clockText(other.dropSeconds)}</td>
                    <td className="td">{percentText(dtrFraction(other.firstCrackSeconds, other.dropSeconds))}</td>
                    <td className="td">{lossText(weightLossFraction(other.chargeGrams, other.roastedGrams))}</td>
                    <td className="td" style={other.score === null ? undefined : { fontWeight: 600 }}>{scoreText(other.score)}</td>
                    <td className="td">{rest === null ? BLANK : `${rest} d`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TrialComparison roast={roast} others={Object.values(compared)} />
        <p style={{ margin: 0, ...muted }}>One cupping per roast. Scores can move 1–2 points from one cupping to the next, so a gap that small may not mean anything.</p>
      </section>

      {canEdit && <DeleteRoast roast={roast} lotTitle={roast.lotTitle} onDeleted={() => void navigate({ to: "/" })} />}
    </>
  );
}

function Result({ label, value, note }: { label: string; value: string; note: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontSize: 13, color: "var(--muted)" }}>{label}</span>
      <span style={{ fontSize: 26, fontWeight: 500 }}>{value}</span>
      {note === null ? null : <span style={{ fontSize: 12, color: "var(--muted)" }}>{note}</span>}
    </div>
  );
}

/** Save as profile, with a name such as V4.3 that Record roast and the roast log show. */
function ProfileSave({ roast, primary, save }: { roast: RoastRecord; primary: boolean; save: (name: string) => Promise<void> }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [missing, setMissing] = useState(false);
  const grams = roast.sheet?.nominalGrams ?? roast.intendedGrams ?? roast.chargeGrams;
  const id = `profile-name-${primary ? "a" : "b"}`;
  if (roast.savedAsProfile)
    return <button type="button" className={primary ? "btn" : "btn2"} disabled style={primary ? { alignSelf: "flex-start" } : undefined}>
      Saved as {roast.profileName ?? "profile"}
    </button>;
  if (!naming)
    return <button type="button" className={primary ? "btn" : "btn2"} style={primary ? { alignSelf: "flex-start" } : undefined}
      onClick={() => setNaming(true)}>Save as profile</button>;
  return (
    <form style={{ display: "flex", flexDirection: "column", gap: 6, alignSelf: "flex-start" }}
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() === "") return setMissing(true);
        void save(name.trim());
      }}>
      <label htmlFor={id} className="lbl">Profile name</label>
      <div style={{ display: "flex", gap: 8 }}>
        <input id={id} className="in" value={name} maxLength={40} autoFocus aria-describedby={`${id}-for`}
          onChange={(event) => { setName(event.target.value); setMissing(false); }} style={{ width: 180 }} />
        <button type="submit" className="btn">Save profile</button>
      </div>
      <small id={`${id}-for`} style={{ color: "var(--muted)" }}>For {roast.lotTitle}{grams == null ? "" : ` at ${grams} g`}</small>
      {missing && <small role="alert">Name the profile.</small>}
    </form>
  );
}

/** The profile this roast ran, such as V4.3. Older roasts are named here; their plan is locked. */
function ProfileName({ roast, canEdit, save }: { roast: RoastRecord; canEdit: boolean; save: (name: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(roast.planName ?? "");
  if (editing)
    return (
      <form style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}
        onSubmit={(event) => { event.preventDefault(); void save(name).then(() => setEditing(false)); }}>
        <input className="in" aria-label="Profile this roast ran" value={name} maxLength={40} autoFocus placeholder="V4.3"
          onChange={(event) => setName(event.target.value)} style={{ width: 180 }} />
        <button type="submit" className="btn">Save name</button>
        <button type="button" className="btn2" onClick={() => setEditing(false)}>Cancel</button>
      </form>
    );
  if (roast.planName == null)
    return canEdit
      ? <button type="button" className="lbl" onClick={() => { setName(""); setEditing(true); }}
          style={{ alignSelf: "flex-start", border: 0, background: "transparent", padding: 0, cursor: "pointer", textDecoration: "underline" }}>Name the profile</button>
      : null;
  return (
    <span style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
      <span className="lbl">Profile</span><b style={{ fontSize: 15 }}>{roast.planName}</b>
      {canEdit && <button type="button" aria-label="Rename the profile" onClick={() => { setName(roast.planName ?? ""); setEditing(true); }}
        style={{ border: 0, background: "transparent", padding: 0, cursor: "pointer", textDecoration: "underline", fontSize: 13 }}>Rename</button>}
    </span>
  );
}
