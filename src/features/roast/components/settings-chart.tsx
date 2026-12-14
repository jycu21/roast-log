import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { formatClock } from "../../../entities/run-sheet/run-sheet";
import { bandLabel, bandsOf, bandY as y, stepPath } from "../../../entities/run-sheet/setting-bands";
import { settingAt, settingSteps, type Step } from "../lib/roast";

const LEFT = 60;
const RIGHT = 980;
const TOP = 20;
const GRID = "rgba(82,169,127,";

export interface ChartRoast {
  rows: readonly RunSheetRow[];
  firstCrackSeconds: number | null;
}

/** Where the plan held a different setting from the roast, as separate stretches. */
const differences = (actual: readonly Step[], planned: readonly Step[], end: number) => {
  const cuts = [...new Set([...actual, ...planned].map((s) => s.from).filter((t) => t < end))].sort((a, b) => a - b);
  return cuts.flatMap((from, index) => {
    const to = cuts[index + 1] ?? end;
    const was = settingAt(planned, from);
    const now = settingAt(actual, from);
    return was === null || was === now ? [] : [{ from, to, was, now }];
  });
};

/** Heat, air and drum from charge to drop: the roast solid, the plan dashed only where it differed. */
export function SettingsChart({
  controls,
  roast,
  planned,
  compared,
  milestones,
  end,
}: {
  controls: readonly RoasterControl[];
  roast: ChartRoast;
  planned: readonly RunSheetRow[] | null;
  compared: readonly ChartRoast[];
  milestones: { dryEndSeconds: number | null; firstCrackSeconds: number | null; dropSeconds: number | null };
  end: number;
}) {
  const x = (seconds: number) => LEFT + (seconds / end) * (RIGHT - LEFT);
  const stepsOf = (rows: readonly RunSheetRow[], fc: number | null) => controls.map((c) => settingSteps(rows, c.id, fc));
  const actual = stepsOf(roast.rows, roast.firstCrackSeconds);
  const plan = planned === null ? null : stepsOf(planned, roast.firstCrackSeconds);
  const bands = bandsOf(controls, actual.map((steps) => steps.map((s) => s.value)), { top: TOP, first: 100, rest: 70, gap: 20 });
  const height = (bands.at(-1)?.bottom ?? TOP) + 30;
  const stop = milestones.dropSeconds ?? end;

  const markers = [
    milestones.dryEndSeconds === null ? null : { at: milestones.dryEndSeconds, label: `DRY END ${formatClock(milestones.dryEndSeconds)}`, after: true },
    milestones.firstCrackSeconds === null ? null : { at: milestones.firstCrackSeconds, label: `FC ${formatClock(milestones.firstCrackSeconds)}`, after: false },
    milestones.dropSeconds === null ? null : { at: milestones.dropSeconds, label: "DROP", after: false },
  ].filter((m): m is { at: number; label: string; after: boolean } => m !== null);

  return (
    <svg viewBox={`0 0 1000 ${height}`} role="img" aria-label="Heat, air and drum settings from charge to drop"
      style={{ display: "block", width: "100%", height: "auto" }}>
      <g fontFamily="Geist,sans-serif" fontSize="12" fill="#5E5C55">
        {bands.map((band) => (
          <text key={band.control.id} x="0" y={band.top + 14}>
            {bandLabel(band.control).toUpperCase()}
          </text>
        ))}
        {Array.from({ length: Math.floor(end / 120) + 1 }, (_, i) => i * 120).map((s) => (
          <text key={s} x={s === end ? RIGHT : x(s) - (s === 0 ? 4 : 8)} y={height - 6} textAnchor={s === end ? "end" : undefined}>{formatClock(s)}</text>
        ))}
      </g>
      <g aria-hidden="true">
        {Array.from({ length: end / 30 + 1 }, (_, i) => i * 30).map((s) => (
          <path key={s} d={`M${x(s)} ${TOP}V${height - 30}`} stroke={`${GRID}${s % 60 === 0 ? 0.38 : 0.16})`} strokeWidth="1" />
        ))}
        <g stroke={`${GRID}.16)`} strokeWidth="1">
          {bands.flatMap((band) =>
            Array.from({ length: Math.floor((band.max - band.min) / band.square) + 1 }, (_, i) => band.min + i * band.square).map((v) => (
              <path key={`${band.control.id}-${v}`} d={`M${LEFT} ${y(band, v).toFixed(1)}H${RIGHT}`} />
            )),
          )}
        </g>
      </g>
      <g stroke="#D3D1C8" strokeWidth="1">
        <path d={bands.map((band) => `M${LEFT} ${band.bottom}H${RIGHT}`).join("")} />
        <path d={markers.map((m) => `M${x(m.at)} 14V${height - 24}`).join("")} strokeDasharray="2 4" />
      </g>
      <g fontFamily="Geist,sans-serif" fontSize="11" fill="#17160F">
        {markers.map((m) => (
          <text key={m.label} x={x(m.at) + (m.after ? 5 : -5)} y={m.label === "DROP" ? height - 20 : 14} textAnchor={m.after ? undefined : "end"}>{m.label}</text>
        ))}
      </g>
      {compared.map((other, index) =>
        stepsOf(other.rows, other.firstCrackSeconds).map((steps, c) => (
          <path key={`${index}-${c}`} d={stepPath(steps, bands[c]!, x, stop)} fill="none" stroke="#A6D9BC" strokeWidth="2" />
        )),
      )}
      {bands.map((band, c) => (
        <g key={band.control.id}>
          <path d={stepPath(actual[c]!, band, x, stop)} fill="none" stroke="#17160F" strokeWidth="2.5" />
          {plan === null ? null : differences(actual[c]!, plan[c]!, stop).map((d) => (
            <g key={d.from}>
              <path d={`M${x(d.from)} ${y(band, d.now ?? d.was)}V${y(band, d.was)}H${x(d.to)}`} fill="none" stroke="#17160F" strokeWidth="1.5" strokeDasharray="5 4" />
              <rect x={x(d.from) - 6} y={Math.min(y(band, d.was), y(band, d.now ?? d.was)) - 6} width="12"
                height={Math.abs(y(band, d.was) - y(band, d.now ?? d.was)) + 12} fill="var(--neon)" opacity=".75" />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}
