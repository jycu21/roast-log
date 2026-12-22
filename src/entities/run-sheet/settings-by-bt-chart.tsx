import { useId } from "react";
import type { RoasterControl } from "../../shared/api/contracts";
import { formatClock } from "./run-sheet";
import { bandLabel, bandsOf, bandY as y } from "./setting-bands";
import { phaseLabel, type BandPhase, type BtStep } from "./bt-plot";
import { shownOf, type BtDomain, type BtView } from "./bt-zoom";

const PHASE_COLOUR = { Drying: "var(--phase-drying)", Maillard: "var(--phase-maillard)", Dev: "var(--phase-development)" } as const;
const GRID = "rgba(82,169,127,";
/** Heat, air, drum: one colour per control, in the roaster's own order. */
const COLOURS = ["#257de0", "#f47230", "#00b894", "#6a4ce2"];

/** Full size, drawn 1000 wide; compact is for a phone, drawn 400 wide so its words stay readable. */
const SIZES = {
  full: { width: 1000, left: 60, charge: 56, right: 980, band: 30, font: 12, mark: 11, first: 100, rest: 70, gap: 20, dot: 6 },
  compact: { width: 400, left: 34, charge: 30, right: 386, band: 16, font: 10, mark: 9, first: 56, rest: 40, gap: 10, dot: 4.5 },
} as const;

/** Where the BT axis runs in the drawing, which is `width` wide: from `from` to `to`. */
export const plotArea = (compact: boolean) => {
  const S = compact ? SIZES.compact : SIZES.full;
  return { width: S.width, from: S.left + S.charge + 8, to: S.right };
};

/** All the BT the chart shows unzoomed: from just under the lowest step or marker to just past the last step or drop. */
export function btDomain(steps: readonly BtStep[], compare: readonly BtStep[] | undefined, moments: readonly BtMoment[]): BtDomain {
  const rising = [...steps, ...(compare ?? [])].flatMap((s) => (s.c === null ? [] : [s.c]));
  const placed = moments.flatMap((m) => (m.c === null ? [] : [m.c]));
  const drop = moments.find((m) => m.label === "DROP")?.c ?? null;
  const low = Math.floor((Math.min(...rising, ...placed) - 5) / 5) * 5;
  const lastC = Math.max(...rising, drop ?? -Infinity);
  return { low, high: Math.ceil((lastC + 4) / 5) * 5 };
}

export interface BtMoment {
  label: string;
  seconds: number | null;
  c: number | null;
}

/**
 * A change to point out: a dot on a control's line at a step, in that line's
 * colour, with its label. A step that was added or moved, with no setting to
 * point at, is a diamond on the BT axis instead.
 */
export interface ChartMark {
  /** The step's BT; null for charge. */
  c: number | null;
  controlId: string;
  value: number;
  label: string;
  /** The step itself changed (added or moved), not one of its settings. */
  step?: boolean;
  /** Placed first, and on a compact chart the only ones labelled: the selected step's. */
  focus: boolean;
}

/**
 * Heat, air and drum along rising BT, for a sheet whose steps all start at a
 * BT. Charge gets its own column on the left: BT falls after charge and only
 * rises again after the turning point, so charge has no place on the BT line.
 * The charge settings hold until the first BT step.
 *
 * On the plan page it also draws the sheet the plan started from, dashed,
 * marks each change with a dot and shades the selected step.
 */
export function SettingsByBtChart({
  controls,
  steps,
  chargeC,
  moments,
  phases = [],
  compare,
  marks = [],
  selected = null,
  compact = false,
  view = null,
}: {
  controls: readonly RoasterControl[];
  steps: readonly BtStep[];
  chargeC: number | null;
  moments: readonly BtMoment[];
  /** Drying, Maillard and development; drawn along BT when dry end and first crack have a BT, up to drop or the last step. */
  phases?: readonly BandPhase[];
  /** The sheet the plan started from, drawn dashed under it. */
  compare?: readonly BtStep[];
  marks?: readonly ChartMark[];
  /** The selected step, from its BT (null: charge) to the next step's. */
  selected?: { from: number | null; to: number | null } | null;
  compact?: boolean;
  /** The stretch of BT to show, zoomed in; null shows it all. Charge shows only while the view starts at the left end. */
  view?: BtView | null;
}) {
  const clipId = useId();
  const S = compact ? SIZES.compact : SIZES.full;
  const { left: LEFT, right: RIGHT, band: BAND } = S;
  const all = [...steps, ...(compare ?? [])];
  const rising = all.flatMap((s) => (s.c === null ? [] : [s.c]));
  const placed = moments.filter((m): m is BtMoment & { c: number } => m.c !== null);
  const drop = moments.find((m) => m.label === "DROP")?.c ?? null;
  const domain = btDomain(steps, compare, moments);
  const { low, high } = domain;
  const shown = shownOf(view, domain);
  const zoomed = shown.lo > low + 0.01 || shown.hi < high - 0.01;
  const axisLeft = LEFT + S.charge + 8;
  const x = (c: number) => axisLeft + ((c - shown.lo) / (shown.hi - shown.lo)) * (RIGHT - axisLeft);
  // Zoomed in past the left end, charge is off the chart: what is drawn stops at the BT axis.
  const clipLeft = shown.lo > low + 0.01 ? axisLeft - 4 : LEFT;
  const inView = (px: number) => !zoomed || (px >= clipLeft - 0.5 && px <= RIGHT + 0.5);
  const end = x(drop ?? Math.max(...rising, low) + 3);
  // Each phase spans the BT it ran across, so its edges meet the dry end, first crack and drop lines below.
  const at = (label: string) => moments.find((m) => m.label === label)?.c ?? null;
  const edges = [at("DRY END"), at("FC"), drop ?? Math.max(...rising, low) + 3];
  const band = phases.length === 3 && edges.every((c) => c !== null) && edges[0]! < edges[1]! && edges[1]! < edges[2]!
    ? phases.map((phase, i) => ({ phase, from: i === 0 ? LEFT : x(edges[i - 1]!), to: x(edges[i]!) })) : null;
  const TOP = band ? BAND + (compact ? 22 : 40) : compact ? 14 : 20;
  const labelY = TOP - (compact ? 5 : 8);

  const values = controls.map((c) => all.flatMap((s) => (s.settings[c.id] == null ? [] : [s.settings[c.id]!])));
  const bands = bandsOf(controls, values, { top: TOP, first: S.first, rest: S.rest, gap: S.gap });
  const height = (bands.at(-1)?.bottom ?? TOP) + (compact ? 30 : 36);
  // Zoomed in, the ticks come closer together so there are still a few to read.
  const span = shown.hi - shown.lo;
  const step = !zoomed ? (compact ? 20 : 10) : compact ? (span > 80 ? 20 : span > 40 ? 10 : span > 20 ? 5 : 2) : span > 80 ? 10 : span > 40 ? 5 : span > 20 ? 2 : 1;
  const ticks = Array.from({ length: Math.floor((shown.hi - shown.lo) / step) + 1 }, (_, i) => Math.ceil(shown.lo / step) * step + i * step)
    .filter((c) => c <= shown.hi && (!zoomed || (x(c) >= axisLeft + (compact ? 8 : 14) && x(c) <= RIGHT - 4)));
  const xOf = (c: number | null) => (c === null ? LEFT + 4 : x(c));

  const path = (list: readonly BtStep[], controlId: string, band: (typeof bands)[number]) => {
    let d = "";
    list.forEach((s, index) => {
      const value = s.settings[controlId];
      if (value == null) return;
      const level = y(band, value).toFixed(1);
      const from = xOf(s.c);
      const next = list[index + 1]?.c;
      const to = next == null ? end : x(next);
      d += `${d === "" ? `M${from.toFixed(1)} ${level}` : `L${from.toFixed(1)} ${level}`}H${to.toFixed(1)}`;
    });
    return d;
  };

  // Each label is a pill in its line's colour, in the first free spot near its dot: beside it, then further up or
  // down, joined to it by a short line. No pill covers a dot, another pill or a line's own step. The selected
  // step's are placed first. One with no free spot is left as the dot's tooltip.
  const floor = bands.at(-1)?.bottom ?? height;
  const dots = marks.flatMap((m) => {
    if (m.step) {
      const cx = m.c === null ? LEFT + 4 + S.dot : x(m.c);
      return inView(cx) ? [{ ...m, x: cx, y: floor, first: false, color: "#161512" }] : [];
    }
    const b = bands.find((bd) => bd.control.id === m.controlId);
    if (!b) return [];
    const cx = m.c === null ? LEFT + 4 + S.dot : x(m.c);
    const index = bands.indexOf(b);
    return inView(cx) ? [{ ...m, x: cx, y: y(b, m.value), first: index === 0, color: COLOURS[index % COLOURS.length]! }] : [];
  });
  const pad = S.dot + 2;
  const boxes = dots.map((d) => [d.x - pad, d.y - pad, d.x + pad, d.y + pad] as const);
  const hits = (b: readonly number[]) => boxes.some((o) => b[0]! < o[2] && b[2]! > o[0] && b[1]! < o[3] && b[3]! > o[1]);
  const pillH = S.mark + 7, swatch = S.mark * 0.32;
  const pills: { x: number; y: number; w: number; text: string; color: string }[] = [];
  const leads: { x1: number; y1: number; x2: number; y2: number; color: string }[] = [];
  const unit = pillH + 3;
  [...dots].sort((a, b) => Number(b.focus) - Number(a.focus) || a.x - b.x).forEach((d) => {
    if (compact && !d.focus) return;
    const w = d.label.length * S.mark * 0.58 + swatch * 2 + 14;
    const below = [unit, unit * 2, unit * 3, unit * 4], above = [-unit, -unit * 2, -unit * 3, -unit * 4];
    const tries = d.step ? above : d.first ? below.flatMap((v, i) => [v, above[i]!]) : above.flatMap((v, i) => [v, below[i]!]);
    for (const dy of tries) {
      const top = d.y + dy - pillH / 2;
      const spot = ([1, -1] as const).map((side) => {
        const left = side < 0 ? d.x - S.dot - 4 - w : d.x + S.dot + 4;
        return { left, box: [left - 2, top - 2, left + w + 2, top + pillH + 2] };
      }).find(({ box }) => box[0]! >= clipLeft && box[2]! <= S.width && box[1]! >= TOP - 6 && box[3]! <= floor + 2 && !hits(box));
      if (!spot) continue;
      boxes.push(spot.box as unknown as readonly [number, number, number, number]);
      pills.push({ x: spot.left, y: top, w, text: d.label, color: d.color });
      // The line runs from the dot to the pill's nearer end.
      const end = spot.left > d.x ? spot.left : spot.left + w;
      leads.push({ x1: d.x, y1: d.y, x2: end, y2: Math.min(Math.max(d.y, top + 2), top + pillH - 2), color: d.color });
      return;
    }
  });
  const shade = selected ? { from: selected.from === null ? LEFT : x(selected.from), to: selected.to === null ? end : x(selected.to) } : null;

  return (
    <svg viewBox={`0 0 ${S.width} ${height}`} role="img"
      aria-label={compare ? "Heat, air and drum along rising BT: this plan as solid lines over the sheet it started from as dashed lines" : "Heat, air and drum settings along rising BT"}
      style={{ display: "block", width: "100%", height: "auto" }}>
      <defs><clipPath id={clipId}><rect x={clipLeft} y={0} width={RIGHT - clipLeft + (zoomed ? 0 : S.width - RIGHT)} height={height} /></clipPath></defs>
      {shade && <rect clipPath={`url(#${clipId})`} x={shade.from} y={TOP - 6} width={Math.max(4, shade.to - shade.from)} height={height - 28 - TOP} fill="#e3eee6" />}
      <g fontFamily="Geist,sans-serif" fontSize={S.font} fill="#5E5C55">
        {bands.map((b) => <text key={b.control.id} x="0" y={b.top + S.font + 2}>{(compact ? b.control.name : bandLabel(b.control)).toUpperCase()}</text>)}
        {ticks.map((c) => <text key={c} x={x(c)} y={height - (compact ? 16 : 20)} textAnchor="middle">{c}</text>)}
        {clipLeft === LEFT && <text x={LEFT + S.charge / 2} y={height - (compact ? 16 : 20)} textAnchor="middle" fill="#17160F">{compact ? "CH" : "CHARGE"}</text>}
        {chargeC === null || compact || clipLeft !== LEFT ? null : <text x={LEFT + S.charge / 2} y={height - 6} textAnchor="middle">{chargeC} °C</text>}
        <text x={RIGHT} y={height - (compact ? 4 : 6)} textAnchor="end">{compact ? "BT °C" : "RISING BT · °C"}</text>
      </g>
      <g aria-hidden="true">
        <g stroke={`${GRID}.16)`} strokeWidth="1">
          {bands.flatMap((b) =>
            Array.from({ length: Math.floor((b.max - b.min) / b.square) + 1 }, (_, i) => b.min + i * b.square).map((v) => (
              <path key={`${b.control.id}-${v}`} d={`M${LEFT} ${y(b, v).toFixed(1)}H${RIGHT}`} />
            )),
          )}
        </g>
        <path d={bands.map((b) => `M${LEFT} ${b.bottom}H${RIGHT}`).join("")} stroke="#D3D1C8" strokeWidth="1" />
        <path d={`M${axisLeft - 4} ${TOP - 6}V${height - 34}`} stroke="#17160F" strokeWidth="1" />
        <path d={placed.filter((m) => inView(x(m.c))).map((m) => `M${x(m.c).toFixed(1)} ${labelY + 2}V${height - 34}`).join("")} stroke="#17160F" strokeWidth="1" strokeDasharray="2 4" />
      </g>
      <g fontFamily="Geist,sans-serif" fontSize={S.mark} fill="#17160F">
        {placed.map((m, i) => {
          if ((compact && m.label === "DROP") || !inView(x(m.c))) return null;
          const label = m.seconds === null ? m.label : `${compact && m.label === "DRY END" ? "DRY" : m.label} ${formatClock(m.seconds)}`;
          const nearEnd = x(m.c) > RIGHT - (compact ? 60 : 120);
          // On a phone dry end and first crack sit close: first crack drops a line so the two never touch.
          const row = compact && m.label === "FC" && i > 0 ? S.mark + 1 : 0;
          return (
            <text key={m.label} x={x(m.c) + (nearEnd ? -4 : 4)} y={m.label === "DROP" ? height - 38 : labelY + row} textAnchor={nearEnd ? "end" : undefined}>{label}</text>
          );
        })}
      </g>
      {band && (
        <g fontFamily="Geist,sans-serif" fontSize={S.font} fontWeight="500" fill="#17160F">
          {band.map(({ phase, from, to }) => {
            const label = phaseLabel(phase);
            // Zoomed in, a phase's label sits at the start of the part in view.
            const a = Math.max(from, clipLeft), b = Math.min(to, RIGHT);
            // A phase too narrow for its label, often development, has it just past its end instead.
            const fits = b - a >= label.length * S.font * 0.57 + 16;
            const after = !fits && !compact && (!zoomed || (b > clipLeft && to + 6 + label.length * S.font * 0.57 <= S.width));
            return (
              <g key={phase.name}>
                <rect x={from} y={0} width={Math.max(0, to - from)} height={BAND} fill={PHASE_COLOUR[phase.name]} clipPath={`url(#${clipId})`} />
                {fits ? <text x={a + 8} y={BAND / 2 + S.font / 3}>{label}</text> : after ? <text x={to + 6} y={BAND / 2 + S.font / 3}>{label}</text> : null}
              </g>
            );
          })}
        </g>
      )}
      <g clipPath={`url(#${clipId})`}>
      {compare && bands.map((b, index) => (
        <path key={`was-${b.control.id}`} d={path(compare, b.control.id, b)} fill="none" stroke={COLOURS[index % COLOURS.length]}
          strokeOpacity=".5" strokeWidth={compact ? 1.5 : 2} strokeDasharray={compact ? "4 3" : "6 5"} />
      ))}
      {bands.map((b, index) => (
        <path key={b.control.id} d={path(steps, b.control.id, b)} fill="none" stroke={COLOURS[index % COLOURS.length]} strokeWidth={compact ? 2 : 2.5} strokeLinejoin="round" />
      ))}
      {leads.map((l, i) => <path key={`lead-${i}`} d={`M${l.x1} ${l.y1}L${l.x2} ${l.y2}`} stroke={l.color} strokeWidth="1.5" />)}
      {dots.map((d, i) => d.step ? (
        <path key={`dot-${i}`} d={`M${d.x} ${d.y - S.dot - 1}L${d.x + S.dot + 1} ${d.y}L${d.x} ${d.y + S.dot + 1}L${d.x - S.dot - 1} ${d.y}Z`}
          fill="#fff" stroke="#161512" strokeWidth="1.5"><title>{d.label}</title></path>
      ) : (
        <circle key={`dot-${i}`} cx={d.x} cy={d.y} r={S.dot} fill={d.color} stroke="#161512" strokeWidth="1.5"><title>{d.label}</title></circle>
      ))}
      </g>
      <g fontFamily="Geist,sans-serif" fontSize={S.mark} fontWeight="600" fill="#17160F">
        {pills.map((l, i) => (
          <g key={`label-${i}`}>
            <rect x={l.x} y={l.y} width={l.w} height={pillH} rx={pillH / 2} fill="#fff" stroke={l.color} strokeWidth="1.25" />
            <circle cx={l.x + 6 + swatch} cy={l.y + pillH / 2} r={swatch} fill={l.color} />
            <text x={l.x + 10 + swatch * 2} y={l.y + pillH / 2 + S.mark * 0.36}>{l.text}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}
