import type { RoasterControl } from "../../../shared/api/contracts";
import { formatClock } from "../../../entities/run-sheet/run-sheet";
import { bandLabel, bandsOf, bandY as y } from "../../../entities/run-sheet/setting-bands";
import { phaseLabel, type BtStep, type Phase } from "../lib/roast";

const LEFT = 60;
const CHARGE_WIDTH = 56;
const RIGHT = 980;
const BAND = 30;
const PHASE_COLOUR = { Drying: "var(--phase-drying)", Maillard: "var(--phase-maillard)", Dev: "var(--phase-development)" } as const;
const GRID = "rgba(82,169,127,";
/** Heat, air, drum: one colour per control, in the roaster's own order. */
const COLOURS = ["#257de0", "#f47230", "#00b894", "#6a4ce2"];

export interface BtMoment {
  label: string;
  seconds: number | null;
  c: number | null;
}

/**
 * Heat, air and drum along rising BT, for a sheet whose steps all start at a
 * BT. Charge gets its own column on the left: BT falls after charge and only
 * rises again after the turning point, so charge has no place on the BT line.
 * The charge settings hold until the first BT step.
 */
export function SettingsByBtChart({
  controls,
  steps,
  chargeC,
  moments,
  phases = [],
}: {
  controls: readonly RoasterControl[];
  steps: readonly BtStep[];
  chargeC: number | null;
  moments: readonly BtMoment[];
  /** Drying, Maillard and development; drawn along BT when dry end, first crack and drop each have a BT. */
  phases?: readonly Phase[];
}) {
  const rising = steps.flatMap((s) => (s.c === null ? [] : [s.c]));
  const placed = moments.filter((m): m is BtMoment & { c: number } => m.c !== null);
  const drop = moments.find((m) => m.label === "DROP")?.c ?? null;
  const low = Math.floor((Math.min(...rising, ...placed.map((m) => m.c)) - 5) / 5) * 5;
  const lastC = Math.max(...rising, drop ?? -Infinity);
  const high = Math.ceil((lastC + 4) / 5) * 5;
  const axisLeft = LEFT + CHARGE_WIDTH + 8;
  const x = (c: number) => axisLeft + ((c - low) / (high - low)) * (RIGHT - axisLeft);
  const end = x(drop ?? (rising.at(-1) ?? low) + 3);
  // Each phase spans the BT it ran across, so its edges meet the dry end, first crack and drop lines below.
  const at = (label: string) => moments.find((m) => m.label === label)?.c ?? null;
  const edges = [at("DRY END"), at("FC"), drop];
  const band = phases.length === 3 && edges.every((c) => c !== null) && edges[0]! < edges[1]! && edges[1]! < edges[2]!
    ? phases.map((phase, i) => ({ phase, from: i === 0 ? LEFT : x(edges[i - 1]!), to: x(edges[i]!) })) : null;
  const TOP = band ? BAND + 40 : 20;
  const labelY = TOP - 8;

  const values = controls.map((c) => steps.flatMap((s) => (s.settings[c.id] == null ? [] : [s.settings[c.id]!])));
  const bands = bandsOf(controls, values, { top: TOP, first: 100, rest: 70, gap: 20 });
  const height = (bands.at(-1)?.bottom ?? TOP) + 36;
  const ticks = Array.from({ length: Math.floor((high - low) / 10) + 1 }, (_, i) => Math.ceil(low / 10) * 10 + i * 10).filter((c) => c <= high);

  const path = (controlId: string, band: (typeof bands)[number]) => {
    let d = "";
    steps.forEach((step, index) => {
      const value = step.settings[controlId];
      if (value == null) return;
      const level = y(band, value).toFixed(1);
      const from = step.c === null ? LEFT + 4 : x(step.c);
      const next = steps[index + 1]?.c;
      const to = next == null ? end : x(next);
      d += `${d === "" ? `M${from.toFixed(1)} ${level}` : `L${from.toFixed(1)} ${level}`}H${to.toFixed(1)}`;
    });
    return d;
  };

  return (
    <svg viewBox={`0 0 1000 ${height}`} role="img" aria-label="Heat, air and drum settings along rising BT"
      style={{ display: "block", width: "100%", height: "auto" }}>
      <g fontFamily="Geist,sans-serif" fontSize="12" fill="#5E5C55">
        {bands.map((band) => <text key={band.control.id} x="0" y={band.top + 14}>{bandLabel(band.control).toUpperCase()}</text>)}
        {ticks.map((c) => <text key={c} x={x(c)} y={height - 20} textAnchor="middle">{c}</text>)}
        <text x={LEFT + CHARGE_WIDTH / 2} y={height - 20} textAnchor="middle" fill="#17160F">CHARGE</text>
        {chargeC === null ? null : <text x={LEFT + CHARGE_WIDTH / 2} y={height - 6} textAnchor="middle">{chargeC} °C</text>}
        <text x={RIGHT} y={height - 6} textAnchor="end">RISING BT · °C</text>
      </g>
      <g aria-hidden="true">
        <g stroke={`${GRID}.16)`} strokeWidth="1">
          {bands.flatMap((band) =>
            Array.from({ length: Math.floor((band.max - band.min) / band.square) + 1 }, (_, i) => band.min + i * band.square).map((v) => (
              <path key={`${band.control.id}-${v}`} d={`M${LEFT} ${y(band, v).toFixed(1)}H${RIGHT}`} />
            )),
          )}
        </g>
        <path d={bands.map((band) => `M${LEFT} ${band.bottom}H${RIGHT}`).join("")} stroke="#D3D1C8" strokeWidth="1" />
        <path d={`M${axisLeft - 4} ${TOP - 6}V${height - 34}`} stroke="#17160F" strokeWidth="1" />
        <path d={placed.map((m) => `M${x(m.c).toFixed(1)} ${labelY + 2}V${height - 34}`).join("")} stroke="#17160F" strokeWidth="1" strokeDasharray="2 4" />
      </g>
      <g fontFamily="Geist,sans-serif" fontSize="11" fill="#17160F">
        {placed.map((m) => {
          const label = m.seconds === null ? m.label : `${m.label} ${formatClock(m.seconds)}`;
          const nearEnd = x(m.c) > RIGHT - 120;
          return (
            <text key={m.label} x={x(m.c) + (nearEnd ? -5 : 5)} y={m.label === "DROP" ? height - 38 : labelY} textAnchor={nearEnd ? "end" : undefined}>{label}</text>
          );
        })}
      </g>
      {band && (
        <g fontFamily="Geist,sans-serif" fontSize="12" fontWeight="500" fill="#17160F">
          {band.map(({ phase, from, to }) => {
            const label = phaseLabel(phase);
            // A phase too narrow for its label, often development, has it just past its end instead.
            const fits = to - from >= label.length * 6.8 + 16;
            return (
              <g key={phase.name}>
                <rect x={from} y={0} width={to - from} height={BAND} fill={PHASE_COLOUR[phase.name]} />
                <text x={fits ? from + 8 : to + 6} y={BAND / 2 + 4}>{label}</text>
              </g>
            );
          })}
        </g>
      )}
      {bands.map((band, index) => (
        <path key={band.control.id} d={path(band.control.id, band)} fill="none" stroke={COLOURS[index % COLOURS.length]} strokeWidth="2.5" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
