import { useLayoutEffect, useRef, useState } from "react";
import type { RoastRecord, RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { formatSheetTime, type RowDiff } from "../../../entities/run-sheet/run-sheet";
import { phases, plotSteps, type BtPlaces, type PlottedStep } from "../../../entities/run-sheet/bt-plot";
import { SettingsByBtChart, type ChartMark } from "../../../entities/run-sheet/settings-by-bt-chart";

const shortName = (control: RoasterControl) => control.name.replace(/\s*%$/, "");

/** Where TP, dry end, first crack and drop sit along BT, from the roast the plan started from. */
export const placesOf = (roast: RoastRecord | null): BtPlaces => ({
  turn: roast?.turningPointTempC ?? null, dryEnd: roast?.dryEndTempC ?? null,
  firstCrack: roast?.firstCrackTempC ?? null, drop: roast?.dropTempC ?? null,
});

/** Whether the plan can be drawn along BT: at least one step past charge on the line, and at most two left off. */
export const drawsByBt = (rows: readonly RunSheetRow[], controls: readonly RoasterControl[], roast: RoastRecord | null): boolean => {
  const plot = plotSteps(rows, controls.map((c) => c.id), placesOf(roast));
  return !!plot && plot.steps.length >= 2 && plot.skipped <= 2;
};

/** The dots for what changed from the starting sheet, each on the step it changed. */
export const chartMarks = (diffs: readonly RowDiff[], plotted: readonly PlottedStep[], controls: readonly RoasterControl[],
  selected: string | null): ChartMark[] =>
  diffs.flatMap((diff) => {
    const at = plotted.find((s) => s.id === diff.row.id);
    if (!at) return [];
    const focus = diff.row.id === selected;
    const changed = controls.filter((c) => c.id in diff.settingsWas);
    const marks = changed.flatMap((c) => {
      const value = at.settings[c.id];
      if (value == null) return [];
      const now = diff.row.settings[c.id] ?? null;
      const was = diff.settingsWas[c.id] ?? null;
      const label = diff.status === "ADDED" ? `${shortName(c)} ${now ?? "blank"} · new step`
        : `${shortName(c)} ${now ?? "blank"} · was ${was ?? "blank"}`;
      return [{ c: at.c, controlId: c.id, value, label, focus }];
    });
    if (marks.length > 0) return marks;
    // A step that only moved, or was added with nothing typed yet, gets one dot on the first control.
    const first = controls[0];
    const value = first ? at.settings[first.id] : null;
    if (!first || value == null || !(diff.status === "ADDED" || diff.timeWas)) return [];
    const label = diff.status === "ADDED" ? `New step${at.c === null ? "" : ` at ${at.c} °C`}`
      : `Moved${at.c === null ? "" : ` to ${at.c} °C`} · was ${formatSheetTime(diff.timeWas!)}`;
    return [{ c: at.c, controlId: first.id, value, label, focus }];
  });

/**
 * Machine settings by BT for the plan: the plan as solid lines over the sheet
 * it started from, dashed, with a dot at each change. Phases, TP, dry end,
 * first crack and drop come from the roast it started from (for a saved
 * profile, the roast it was saved from). On a phone the chart is compact and
 * pinned above the steps while they scroll, and can be hidden.
 */
export function PlanBtChart({ rows, sourceRows, sourceName, roast, controls, diffs, selected, compact }: {
  rows: readonly RunSheetRow[];
  /** The starting sheet; null for a blank start, which draws only the plan. */
  sourceRows: readonly RunSheetRow[] | null;
  sourceName: string | null;
  roast: RoastRecord | null;
  controls: readonly RoasterControl[];
  diffs: readonly RowDiff[];
  selected: string | null;
  compact: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [showSource, setShowSource] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  // The steps' column heads stick just under the pinned chart, so they need its height.
  useLayoutEffect(() => {
    const el = box.current;
    const host = el?.parentElement;
    if (!el || !host || !compact) return;
    const set = () => host.style.setProperty("--plan-chart-h", `${el.offsetHeight}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(el);
    return () => { watch.disconnect(); host.style.removeProperty("--plan-chart-h"); };
  }, [compact]);

  const ids = controls.map((c) => c.id);
  const places = placesOf(roast);
  const plan = plotSteps(rows, ids, places);
  const source = sourceRows ? plotSteps(sourceRows, ids, places) : null;
  if (!plan || plan.steps.length < 2 || controls.length === 0) return null;

  const parts = roast ? phases(roast.dryEndSeconds, roast.firstCrackSeconds, roast.dropSeconds) : [];
  const btPhases = !!roast && parts.length === 3 && roast.dryEndTempC != null && roast.firstCrackTempC != null && roast.dropTempC != null
    && roast.dryEndTempC < roast.firstCrackTempC && roast.firstCrackTempC < roast.dropTempC;
  const moments = roast ? [
    { label: "TP", seconds: roast.turningPointSeconds ?? null, c: roast.turningPointTempC ?? null },
    { label: "DRY END", seconds: roast.dryEndSeconds, c: roast.dryEndTempC ?? null },
    { label: "FC", seconds: roast.firstCrackSeconds, c: roast.firstCrackTempC ?? null },
    { label: "DROP", seconds: roast.dropSeconds, c: roast.dropTempC ?? null },
  ] : [];
  const marks = chartMarks(diffs, plan.steps, controls, selected);
  const at = plan.steps.findIndex((s) => s.id === selected);
  const shade = at < 0 ? null : { from: plan.steps[at]!.c, to: plan.steps[at + 1]?.c ?? null };
  const count = marks.length;
  const changes = `${count} ${count === 1 ? "change" : "changes"} marked`;

  const legend = (
    <div className="plan-chart-legend">
      <span><svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeWidth="2.5" /></svg>This plan</span>
      {source && sourceName && <span><svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeOpacity=".5" strokeWidth="2" strokeDasharray="5 4" /></svg>Started from {sourceName}</span>}
      {count > 0 && !compact && <span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="var(--neon)" stroke="#161512" strokeWidth="1.5" /></svg>{changes}</span>}
    </div>
  );
  const toggles = (
    <>
      {source && sourceName && <label className="plan-chart-check"><input type="checkbox" checked={showSource} onChange={(event) => setShowSource(event.target.checked)} /> Show {sourceName}</label>}
      {compact && count > 0 && <span className="plan-note">{changes}</span>}
      {compact && <button type="button" className="plan-link" onClick={() => setOpen(false)}>Hide chart</button>}
    </>
  );
  const note = [
    "Along BT, not time.",
    roast ? `Phases and markers come from ${roast.number}.` : "",
    plan.skipped > 0 ? `${plan.skipped} ${plan.skipped === 1 ? "step starts" : "steps start"} at a time, not a BT, so ${plan.skipped === 1 ? "it isn't" : "they aren't"} drawn.` : "",
  ].filter(Boolean).join(" ");

  return (
    <div ref={box} className={compact ? "plan-chart pinned" : "plan-chart"}>
      {compact && !open ? (
        <div className="plan-chart-bar">
          <span>Chart hidden{count > 0 ? ` · ${changes}` : ""}</span>
          <button type="button" className="plan-link" onClick={() => setOpen(true)}>Show chart</button>
        </div>
      ) : (<>
        <div className="plan-chart-hd">
          {!compact && <h3>Machine settings by BT</h3>}
          {legend}
        </div>
        <SettingsByBtChart controls={controls} steps={plan.steps} chargeC={null} phases={btPhases ? parts : []} moments={moments}
          compare={showSource && source ? source.steps : undefined} marks={marks} selected={shade} compact={compact} />
        <div className="plan-chart-ft">
          {!compact && <span className="plan-note">{note}</span>}
          {toggles}
        </div>
      </>)}
    </div>
  );
}
