import type { CSSProperties, ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { RoastRecord } from "../../../shared/api/contracts";
import { BLANK, formatDay, gramsText, lossText, percentText, scoreText } from "../../../entities/roast-log/display";
import { dtrFraction, restDays, weightLossFraction } from "../../../entities/roast-log/maths";
import { formatClock, formatSheetTime } from "../../../entities/run-sheet/run-sheet";
import { columnHeader, type RunSheetColumn } from "../../../entities/run-sheet/run-sheet-table";
import { TARGET_MOMENTS, againstTarget, lineRoasts, momentTimes, rangeText, settingsChanged, settingsSteps } from "../../../entities/run-sheet/targets";

const cell: CSSProperties = { padding: "10px 8px", fontSize: 14, borderTop: "1px solid var(--line)" };

/** The roast against the targets of the plan it ran. Nothing when the plan set none. */
export function TargetVsActual({ roast }: { roast: RoastRecord }) {
  const targets = roast.planTargets ?? null;
  const limit = roast.sheet?.maxDropC ?? null;
  if (targets === null && limit === null) return null;
  const actual = momentTimes(roast);
  const drop = roast.dropTempC;
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Target vs actual</h2>
      <div style={{ overflowX: "auto" }}>
        <table aria-label="Target vs actual" style={{ width: "100%", minWidth: 420, borderCollapse: "collapse" }}>
          <thead><tr>{["Moment", "Target", "Actual", "Result"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {TARGET_MOMENTS.map(([key, label]) => {
              const range = targets?.[key];
              const value = actual[key];
              const result = range ? againstTarget(range, value) : null;
              return (
                <tr key={key}>
                  <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 600 }}>{label}</th>
                  <td style={{ ...cell, color: range ? undefined : "var(--muted)" }}>{range ? rangeText(range) : "No target"}</td>
                  <td style={cell}>{value === null ? BLANK : formatClock(value)}</td>
                  <td style={{ ...cell, fontWeight: result && result !== "Inside" ? 600 : undefined }}>{result ?? ""}</td>
                </tr>
              );
            })}
            {limit !== null && (
              <tr>
                <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 600 }}>Drop BT</th>
                <td style={cell}>≤ {limit} °C</td>
                <td style={cell}>{drop === null ? BLANK : `${drop} °C`}</td>
                <td style={{ ...cell, fontWeight: drop !== null && drop > limit ? 600 : undefined }}>
                  {drop === null ? "Not recorded" : drop > limit ? `${drop - limit} °C over` : "Inside"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const signed = (n: number, text: string) => `${n > 0 ? "+" : "−"}${text}`;
const secondsMoved = (d: number) => signed(d, Math.abs(d) >= 60 ? formatClock(Math.abs(d)) : `${Math.abs(d)} s`);
const degreesMoved = (d: number) => signed(d, String(Number(Math.abs(d).toFixed(2))));

/** A milestone row: each roast's value, and how far it moved from the roast before, which `moved` says when both are known. */
interface Milestone { label: string; value: (r: RoastRecord) => number | null; text: (v: number, r: RoastRecord) => string; moved?: (d: number) => string }
const celsius = (v: number) => `${v} °C`;
const clock = (v: number) => formatClock(v);
const MILESTONES: readonly Milestone[] = [
  { label: "Green weight", value: (r) => r.chargeGrams, text: gramsText },
  { label: "Charge BT", value: (r) => r.chargeC, text: celsius, moved: degreesMoved },
  { label: "Turning point", value: (r) => r.turningPointSeconds ?? null, text: clock, moved: secondsMoved },
  { label: "Dry end", value: (r) => momentTimes(r).drying, text: clock, moved: secondsMoved },
  { label: "First crack", value: (r) => momentTimes(r).firstCrack, text: clock, moved: secondsMoved },
  { label: "First crack BT", value: (r) => r.firstCrackTempC ?? null, text: celsius, moved: degreesMoved },
  { label: "Drop", value: (r) => (momentTimes(r).development === null ? null : r.dropSeconds), text: clock, moved: secondsMoved },
  { label: "Drop BT", value: (r) => r.dropTempC, text: celsius, moved: degreesMoved },
  { label: "Development", value: (r) => momentTimes(r).development, moved: secondsMoved,
    text: (v, r) => `${formatClock(v)} · ${percentText(dtrFraction(r.firstCrackSeconds, r.dropSeconds))}` },
  { label: "Weight loss", value: (r) => weightLossFraction(r.chargeGrams, r.roastedGrams), text: lossText },
  { label: "Rest days", value: (r) => restDays(r.roastDate, r.cuppedOn), text: (v) => String(v) },
  { label: "Score", value: (r) => r.score, text: (v) => scoreText(v) },
];

const relCell: CSSProperties = { padding: "10px 12px", fontSize: 15, textAlign: "left", verticalAlign: "top", borderBottom: "1px solid var(--line-soft)", whiteSpace: "nowrap" };
const HERE = "color-mix(in srgb, var(--green-light) 32%, transparent)";
const tableStyle: CSSProperties = { width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" };
// The row names stay in view while the roasts scroll sideways on a narrow screen.
const rowName: CSSProperties = { position: "sticky", left: 0, zIndex: 1, background: "var(--card)" };

/** Every roast of the same coffee, roaster and batch size, one column each, oldest first: what each hit, and the settings each ran. */
export function RelatedRoasts({ roast, near, columns, selectedIds, onCompare, children }: {
  roast: RoastRecord;
  near: readonly RoastRecord[];
  columns: readonly RunSheetColumn[];
  selectedIds: ReadonlySet<string>;
  onCompare: (id: string, checked: boolean) => void;
  children: ReactNode;
}) {
  const run = lineRoasts(roast, [roast, ...near]);
  if (run.length < 2) return <section className="card" aria-label="Roast checkpoints">{children}</section>;
  const canCompare = !roast.draft;
  const here = (r: RoastRecord) => r.id === roast.id;
  const steps = settingsSteps(run);
  const cells = steps.flatMap((s) => s.cells.filter((c): c is Readonly<Record<string, number>> => c !== null && c !== "none"));
  // A control set the same at every step of every roast is said once, not repeated in every cell.
  const valuesOf = (id: string) => new Set(cells.map((c) => c[id]).filter((v) => v !== undefined));
  const shown = columns.filter((c) => valuesOf(c.id).size > 1);
  const steady = columns.flatMap((c) => { const values = [...valuesOf(c.id)]; return values.length === 1 ? [`${c.label} ${values[0]}`] : []; });
  const settingText = (c: Readonly<Record<string, number>>) => shown.map((col) => c[col.id] ?? BLANK).join(" · ");
  const head = (first: string) => (
    <thead>
      <tr>
        <th scope="col" className="th" style={{ ...rowName, width: 136, padding: "10px 12px" }}>{first}</th>
        {run.map((r) => (
          <th key={r.id} scope="col" style={{ ...relCell, borderBottom: "1.5px solid var(--ink-text)", verticalAlign: "bottom", background: here(r) ? "var(--green-light)" : undefined }}>
            <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: 17, fontWeight: 600 }}>
                {here(r) ? r.number : <Link to="/roasts/$roastId" params={{ roastId: r.id }} style={{ textDecoration: "underline" }}>{r.number}</Link>}
              </span>
              <span className="lbl" style={{ color: here(r) ? "var(--ink-text)" : undefined }}>{here(r) ? "This roast" : formatDay(r.roastedAt)}</span>
            </span>
          </th>
        ))}
      </tr>
    </thead>
  );
  return (
    <section className="card" aria-labelledby="related-roasts" style={{ display: "flex", flexDirection: "column", gap: 24, minWidth: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h2 id="related-roasts" style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Related roasts</h2>
        <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>
          {[roast.lotTitle, roast.chargeGrams === null ? null : `${Math.round(roast.chargeGrams)} g`, roast.roasterName].filter(Boolean).join(" · ")} · {run.length} roasts, oldest first
        </p>
        {canCompare && <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>Tick a roast to compare it with this one.</p>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>Milestones and results</h3>
        <div style={{ overflowX: "auto" }}>
          <table aria-label="Milestones of related roasts" style={{ ...tableStyle, minWidth: 136 + run.length * 150 }}>
            {head("Milestone")}
            <tbody>
              {canCompare && (
                <tr>
                  <th scope="row" style={{ ...relCell, ...rowName, fontWeight: 500 }}>Compare</th>
                  {run.map((r) => (
                    <td key={r.id} style={{ ...relCell, background: here(r) ? HERE : undefined }}>
                      {here(r) ? BLANK : (
                        <input type="checkbox" aria-label={`Compare ${r.number}`} checked={selectedIds.has(r.id)}
                          onChange={(event) => onCompare(r.id, event.target.checked)} style={{ width: 18, height: 18 }} />
                      )}
                    </td>
                  ))}
                </tr>
              )}
              {MILESTONES.map((m) => (
                <tr key={m.label}>
                  <th scope="row" style={{ ...relCell, ...rowName, fontWeight: 500, whiteSpace: "normal" }}>{m.label}</th>
                  {run.map((r, i) => {
                    const v = m.value(r);
                    const before = i > 0 ? m.value(run[i - 1]!) : null;
                    const d = v !== null && before !== null && m.moved ? v - before : 0;
                    return (
                      <td key={r.id} style={{ ...relCell, background: here(r) ? HERE : undefined }}>
                        <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8 }}>
                          {v === null ? BLANK : m.text(v, r)}
                          {d !== 0 && <span style={{ fontSize: 13, color: "var(--muted)" }}>{m.moved!(d)}</span>}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {steps.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "6px 24px" }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>
              Settings {shown.length > 0 && <span style={{ fontWeight: 400, color: "var(--muted)" }}>{shown.map(columnHeader).join(" · ")}</span>}
            </h3>
            <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}>
              <span aria-hidden="true" style={{ width: 14, height: 14, background: "var(--lime)", border: "1px solid #c9d17f" }} />
              {["Changed from the roast before", ...steady.map((s) => `${s} on every roast`)].join(" · ")}
            </p>
          </div>
          <div style={{ overflowX: "auto", position: "relative" }}>
            <table aria-label="Settings of related roasts" style={{ ...tableStyle, minWidth: 136 + run.length * 150 }}>
              {head("Step")}
              <tbody>
                {steps.map((step, s) => (
                  <tr key={s}>
                    <th scope="row" style={{ ...relCell, ...rowName, padding: "8px 12px", fontSize: 14, fontWeight: 500 }}>{formatSheetTime(step.time)}</th>
                    {step.cells.map((c, i) => {
                      const changed = i > 0 && settingsChanged(step.cells[i - 1]!, c);
                      return (
                        <td key={run[i]!.id} style={{ ...relCell, padding: "8px 12px", fontSize: 14,
                          background: changed ? "var(--lime)" : here(run[i]!) ? HERE : undefined, fontWeight: changed ? 600 : undefined,
                          color: c === null || c === "none" ? "var(--muted)" : undefined }}>
                          {c === null ? "Not recorded" : c === "none" ? "No step" : settingText(c) || "Same"}
                          {changed && <span className="vh"> (changed)</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {children}
    </section>
  );
}
