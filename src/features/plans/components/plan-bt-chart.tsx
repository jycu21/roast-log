import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { RoastRecord, RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { formatSheetTime, type RowDiff } from "../../../entities/run-sheet/run-sheet";
import { phases, plotSteps, type BandPhase, type BtPlaces, type PlottedStep } from "../../../entities/run-sheet/bt-plot";
import type { Expected } from "../lib/milestones";
import { btDomain, plotArea, SettingsByBtChart, type ChartMark } from "../../../entities/run-sheet/settings-by-bt-chart";
import { MIN_SPAN, panBy, pinch, shownOf, viewText, zoomAround, type BtDomain, type BtView } from "../../../entities/run-sheet/bt-zoom";

const shortName = (control: RoasterControl) => control.name.replace(/\s*%$/, "");

/**
 * Where TP, dry end, first crack and drop sit along BT: dry end and first
 * crack where the plan expects them, the rest from the roast it started from.
 */
export const placesOf = (roast: RoastRecord | null, expected?: Expected): BtPlaces => ({
  turn: roast?.turningPointTempC ?? null, dryEnd: expected ? expected.dryEnd : roast?.dryEndTempC ?? null,
  firstCrack: expected ? expected.firstCrack : roast?.firstCrackTempC ?? null, drop: roast?.dropTempC ?? null,
});

/** Whether the plan can be drawn along BT: at least one step past charge on the line, and at most two left off. */
export const drawsByBt = (rows: readonly RunSheetRow[], controls: readonly RoasterControl[], roast: RoastRecord | null, expected?: Expected): boolean => {
  const plot = plotSteps(rows, controls.map((c) => c.id), placesOf(roast, expected));
  return !!plot && plot.steps.length >= 2 && plot.skipped <= 2;
};

/**
 * The dots for what changed from the starting sheet, each on the step it
 * changed: a setting reads from the old value to the new one, Heat 60 → 55,
 * and a blank one keeps the setting above, so it reads "held". A step that
 * was added or moved also gets a diamond on the BT axis.
 */
export const chartMarks = (diffs: readonly RowDiff[], plotted: readonly PlottedStep[], controls: readonly RoasterControl[],
  selected: string | null): ChartMark[] =>
  diffs.flatMap((diff) => {
    const at = plotted.find((s) => s.id === diff.row.id);
    if (!at) return [];
    const focus = diff.row.id === selected;
    const changed = controls.filter((c) => c.id in diff.settingsWas);
    const marks: ChartMark[] = changed.flatMap((c) => {
      const value = at.settings[c.id];
      if (value == null) return [];
      const now = diff.row.settings[c.id] ?? null;
      const was = diff.settingsWas[c.id] ?? null;
      const label = diff.status === "ADDED" ? `${shortName(c)} ${now ?? "held"}` : `${shortName(c)} ${was ?? "held"} → ${now ?? "held"}`;
      return [{ c: at.c, controlId: c.id, value, label, focus }];
    });
    const first = controls[0];
    if (!first || !(diff.status === "ADDED" || diff.timeWas)) return marks;
    const was = diff.timeWas;
    const label = diff.status === "ADDED" ? `New step${at.c === null ? "" : ` ${at.c} °C`}`
      : was?.kind === "BT" && at.c !== null ? `Moved ${was.c} → ${at.c} °C`
      : `Moved from ${formatSheetTime(was!)}`;
    return [...marks, { c: at.c, controlId: first.id, value: 0, label, focus, step: true }];
  });

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 16 16" aria-hidden="true"><path d={d} /></svg>;

/** One gesture on the chart: the view and the fingers (or the mouse) when it started. */
interface Gesture {
  view: BtView;
  points: Map<number, number>;
}

/**
 * Zooming the chart along BT. A wide screen has buttons; a mouse drags the
 * chart sideways to move once it is zoomed in. On a phone two fingers pinch
 * to zoom and one drags sideways to move; an up or down swipe still scrolls
 * the page, as the chart lets the browser keep vertical pans.
 */
function useBtZoom(domain: BtDomain | null, compact: boolean) {
  const [view, setView] = useState<BtView | null>(null);
  const points = useRef(new Map<number, number>());
  const gesture = useRef<Gesture | null>(null);
  const area = plotArea(compact);
  // Where a pointer is along the plot, from 0 at its left edge to 1 at its right.
  const fractionAt = (clientX: number, box: DOMRect) =>
    ((clientX - box.left) / box.width * area.width - area.from) / (area.to - area.from);
  const restart = (shown: BtView) => { gesture.current = points.current.size ? { view: shown, points: new Map(points.current) } : null; };

  if (!domain) return { view: null, handlers: {}, zoomed: false, shown: null, domain: null, setView };
  const shown = shownOf(view, domain);
  const zoomed = view !== null && (shown.lo > domain.low + 0.01 || shown.hi < domain.high - 0.01);
  const handlers = {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse" && (event.button !== 0 || !zoomed)) return;
      // Keeps a drag going when the pointer leaves the chart. A pointer the browser no longer knows refuses it.
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the gesture still works inside the chart */ }
      points.current.set(event.pointerId, event.clientX);
      restart(shown);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      const start = gesture.current;
      if (!start || !points.current.has(event.pointerId)) return;
      points.current.set(event.pointerId, event.clientX);
      const box = event.currentTarget.getBoundingClientRect();
      const ids = [...points.current.keys()].filter((id) => start.points.has(id));
      const span = start.view.hi - start.view.lo;
      if (ids.length === 1) {
        // One finger or the mouse: drag along BT, only once zoomed in.
        const id = ids[0]!;
        const moved = (points.current.get(id)! - start.points.get(id)!) / box.width * area.width / (area.to - area.from);
        if (start.view.lo > domain.low + 0.01 || start.view.hi < domain.high - 0.01) setView(panBy(start.view, domain, -moved * span));
      } else if (ids.length >= 2) {
        const [a, b] = ids as [number, number];
        const apart0 = Math.abs(start.points.get(a)! - start.points.get(b)!), apart1 = Math.abs(points.current.get(a)! - points.current.get(b)!);
        if (apart0 < 8 || apart1 < 8) return;
        const at = start.view.lo + fractionAt((start.points.get(a)! + start.points.get(b)!) / 2, box) * span;
        setView(pinch(start.view, domain, at, apart0, apart1, fractionAt((points.current.get(a)! + points.current.get(b)!) / 2, box)));
      }
    },
    onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => { points.current.delete(event.pointerId); restart(shown); },
    onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => { points.current.delete(event.pointerId); restart(shown); },
  };
  return { view: zoomed ? shown : null, handlers, zoomed, shown, domain, setView };
}

/**
 * Machine settings by BT for the plan: the plan as solid lines over the sheet
 * it started from, dashed, with a dot at each change. Phases, TP, dry end,
 * first crack and drop come from the roast it started from (for a saved
 * profile, the roast it was saved from). On a phone the chart is compact and
 * pinned above the steps while they scroll, and can be hidden.
 */
export function PlanBtChart({ rows, sourceRows, sourceName, roast, expected, controls, diffs, selected, compact }: {
  rows: readonly RunSheetRow[];
  /** The starting sheet; null for a blank start, which draws only the plan. */
  sourceRows: readonly RunSheetRow[] | null;
  sourceName: string | null;
  roast: RoastRecord | null;
  /** Where the plan expects dry end and first crack; the phases divide there. */
  expected?: Expected;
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
  const places = placesOf(roast, expected);
  // A marker keeps the roast's time only where the plan expects it at the BT the roast reached it.
  const same = (c: number | null, was: number | null | undefined) => c !== null && was != null && Math.round(was) === c;
  const dry = expected ? expected.dryEnd : roast?.dryEndTempC ?? null;
  const crack = expected ? expected.firstCrack : roast?.firstCrackTempC ?? null;
  const asRoasted = same(dry, roast?.dryEndTempC) && same(crack, roast?.firstCrackTempC);
  const plan = plotSteps(rows, ids, places);
  const source = sourceRows ? plotSteps(sourceRows, ids, places) : null;
  const drawn = !!plan && plan.steps.length >= 2 && controls.length > 0;
  const moments = roast ? [
    { label: "TP", seconds: roast.turningPointSeconds ?? null, c: roast.turningPointTempC ?? null },
    { label: "DRY END", seconds: same(dry, roast.dryEndTempC) ? roast.dryEndSeconds : null, c: dry },
    { label: "FC", seconds: same(crack, roast.firstCrackTempC) ? roast.firstCrackSeconds : null, c: crack },
    { label: "DROP", seconds: roast.dropSeconds, c: roast.dropTempC ?? null },
  ] : [{ label: "DRY END", seconds: null, c: dry }, { label: "FC", seconds: null, c: crack }];
  const compare = showSource && source ? source.steps : undefined;
  const zoom = useBtZoom(drawn ? btDomain(plan!.steps, compare, moments) : null, compact);
  if (!plan || !drawn) return null;

  // The phases divide where dry end and first crack are expected. They carry the roast's times while those are where it reached them.
  const timed = roast && asRoasted ? phases(roast.dryEndSeconds, roast.firstCrackSeconds, roast.dropSeconds) : [];
  const parts: BandPhase[] = dry === null || crack === null ? []
    : timed.length === 3 ? timed : [{ name: "Drying", seconds: null }, { name: "Maillard", seconds: null }, { name: "Dev", seconds: null }];
  const marks = chartMarks(diffs, plan.steps, controls, selected);
  const at = plan.steps.findIndex((s) => s.id === selected);
  const shade = at < 0 ? null : { from: plan.steps[at]!.c, to: plan.steps[at + 1]?.c ?? null };
  const count = marks.length;
  const changes = `${count} ${count === 1 ? "change" : "changes"} marked`;

  const legend = (
    <div className="plan-chart-legend">
      <span><svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeWidth="2.5" /></svg>This plan</span>
      {source && sourceName && <span><svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeOpacity=".5" strokeWidth="2" strokeDasharray="5 4" /></svg>Started from {sourceName}</span>}
      {count > 0 && !compact && <span><svg width="26" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="#257de0" stroke="#161512" strokeWidth="1.5" />
        <circle cx="19" cy="6" r="5" fill="#f47230" stroke="#161512" strokeWidth="1.5" /></svg>{changes}</span>}
    </div>
  );
  // + zooms in on the selected step when one is drawn, else on the middle of the view.
  const shown = zoom.shown!;
  const centre = shade?.from != null ? (shade.to == null ? shade.from : (shade.from + shade.to) / 2) : (shown.lo + shown.hi) / 2;
  const domain = zoom.domain!;
  const span = shown.hi - shown.lo;
  const zoomBar = !compact && (
    <div className="plan-zoom" role="group" aria-label="Zoom the chart along BT">
      <span className="plan-note" aria-live="polite">Showing <strong>{zoom.zoomed ? viewText(shown) : "all of BT"}</strong></span>
      <button type="button" className="btn2" aria-label="Move to lower BT" disabled={!zoom.zoomed || shown.lo <= domain.low + 0.01}
        onClick={() => zoom.setView(panBy(zoom.view, domain, -span / 3))}><Icon d="M10 3L5 8l5 5" /></button>
      <button type="button" className="btn2" aria-label="Move to higher BT" disabled={!zoom.zoomed || shown.hi >= domain.high - 0.01}
        onClick={() => zoom.setView(panBy(zoom.view, domain, span / 3))}><Icon d="M6 3l5 5-5 5" /></button>
      <button type="button" className="btn2" aria-label="Zoom out" disabled={!zoom.zoomed}
        onClick={() => zoom.setView(zoomAround(zoom.view, domain, 1.6, (shown.lo + shown.hi) / 2))}><Icon d="M3 8h10" /></button>
      <button type="button" className="btn2" aria-label={shade?.from != null ? "Zoom in on the selected step" : "Zoom in"} disabled={span <= MIN_SPAN + 0.01}
        onClick={() => zoom.setView(zoomAround(zoom.view, domain, 1 / 1.6, centre))}><Icon d="M3 8h10M8 3v10" /></button>
      <button type="button" className="btn2" disabled={!zoom.zoomed} onClick={() => zoom.setView(null)}>Show all</button>
    </div>
  );
  const toggles = (
    <>
      {source && sourceName && <label className="plan-chart-check"><input type="checkbox" checked={showSource} onChange={(event) => setShowSource(event.target.checked)} /> Show {sourceName}</label>}
      {compact && zoom.zoomed && <span className="plan-note"><strong>{viewText(shown)}</strong></span>}
      {compact && zoom.zoomed && <button type="button" className="plan-link" onClick={() => zoom.setView(null)}>Show all</button>}
      {compact && !zoom.zoomed && count > 0 && <span className="plan-note">{changes}</span>}
      {compact && <button type="button" className="plan-link" onClick={() => setOpen(false)}>Hide chart</button>}
    </>
  );
  const note = [
    "Along BT, not time.",
    dry !== null || crack !== null ? "Dry end and first crack are where you expect them." : "",
    roast ? `${dry !== null || crack !== null ? "TP and drop" : "Phases and markers"} come from ${roast.number}.` : "",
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
          {zoomBar}
        </div>
        <div className={zoom.zoomed ? "plan-chart-zoom zoomed" : "plan-chart-zoom"} {...zoom.handlers}>
          <SettingsByBtChart controls={controls} steps={plan.steps} chargeC={null} phases={parts} moments={moments}
            compare={compare} marks={marks} selected={shade} compact={compact} view={zoom.view} />
        </div>
        <div className="plan-chart-ft">
          {!compact && <span className="plan-note">{note}</span>}
          {toggles}
        </div>
      </>)}
    </div>
  );
}
