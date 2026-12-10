import type { MouseEvent } from "react";
import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { formatClock } from "../../../entities/run-sheet/run-sheet";
import { settingAt, settingSteps, type Step } from "../lib/roast";

const LEFT = 60;
const RIGHT = 980;
const TOP = 20;
const GAP = 20;
const FIRST_BAND = 100;
const BAND = 70;
const GRID = "rgba(82,169,127,";

export interface ChartRoast {
  rows: readonly RunSheetRow[];
  firstCrackSeconds: number | null;
}

interface Band {
  control: RoasterControl;
  top: number;
  bottom: number;
  min: number;
  max: number;
  /** One square, in the control's unit. */
  square: number;
}

/** At most ten squares a band: Heat 0 to 100 in steps of 5 shows squares of 10. */
const squareOf = (span: number, step: number) => {
  let square = step > 0 ? step : span / 10;
  while (span / square > 10) square *= 2;
  return square;
};

const bandsOf = (controls: readonly RoasterControl[], steps: readonly Step[][]): Band[] => {
  let top = TOP;
  return controls.map((control, index) => {
    const values = steps[index]?.map((s) => s.value) ?? [];
    const dataMin = values.length === 0 ? 0 : Math.min(...values);
    const dataMax = values.length === 0 ? 1 : Math.max(...values);
    const min = control.min ?? Math.floor((dataMin - control.step) / control.step) * control.step;
    const max = control.max ?? Math.ceil((dataMax + control.step) / control.step) * control.step;
    const height = index === 0 ? FIRST_BAND : BAND;
    const band = { control, top, bottom: top + height, min, max: max > min ? max : min + 1, square: squareOf(max - min, control.step) };
    top += height + GAP;
    return band;
  });
};

const y = (band: Band, value: number) =>
  band.bottom - ((Math.min(band.max, Math.max(band.min, value)) - band.min) / (band.max - band.min)) * (band.bottom - band.top);

const stepPath = (steps: readonly Step[], band: Band, x: (s: number) => number, end: number) => {
  const shown = steps.filter((step) => step.from <= end);
  return shown
    .map((step, index) => {
      const level = y(band, step.value).toFixed(1);
      return `${index === 0 ? `M${x(step.from).toFixed(1)} ${level}` : `V${level}`}H${x(shown[index + 1]?.from ?? end).toFixed(1)}`;
    })
    .join("");
};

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
  picked,
  onPick,
}: {
  controls: readonly RoasterControl[];
  roast: ChartRoast;
  planned: readonly RunSheetRow[] | null;
  compared: readonly ChartRoast[];
  milestones: { dryEndSeconds: number | null; firstCrackSeconds: number | null; dropSeconds: number | null };
  end: number;
  picked: number | null;
  onPick: (seconds: number) => void;
}) {
  const x = (seconds: number) => LEFT + (seconds / end) * (RIGHT - LEFT);
  const stepsOf = (rows: readonly RunSheetRow[], fc: number | null) => controls.map((c) => settingSteps(rows, c.id, fc));
  const actual = stepsOf(roast.rows, roast.firstCrackSeconds);
  const plan = planned === null ? null : stepsOf(planned, roast.firstCrackSeconds);
  const bands = bandsOf(controls, actual);
  const height = (bands.at(-1)?.bottom ?? TOP) + 30;
  const stop = milestones.dropSeconds ?? end;

  const pick = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * 1000;
    const seconds = Math.round((((at - LEFT) / (RIGHT - LEFT)) * end) / 10) * 10;
    if (seconds >= 0 && seconds <= end) onPick(seconds);
  };

  const markers = [
    milestones.dryEndSeconds === null ? null : { at: milestones.dryEndSeconds, label: `DRY END ${formatClock(milestones.dryEndSeconds)}`, after: true },
    milestones.firstCrackSeconds === null ? null : { at: milestones.firstCrackSeconds, label: `FC ${formatClock(milestones.firstCrackSeconds)}`, after: false },
    milestones.dropSeconds === null ? null : { at: milestones.dropSeconds, label: "DROP", after: false },
  ].filter((m): m is { at: number; label: string; after: boolean } => m !== null);

  return (
    <svg viewBox={`0 0 1000 ${height}`} role="img" aria-label="Heat, air and drum settings from charge to drop"
      onClick={pick} style={{ display: "block", width: "100%", height: "auto", cursor: "crosshair" }}>
      <g fontFamily="Geist,sans-serif" fontSize="12" fill="#5E5C55">
        {bands.map((band) => (
          <text key={band.control.id} x="0" y={band.top + 14}>
            {(band.control.unit === "" || band.control.unit === "level" ? band.control.name : `${band.control.name} ${band.control.unit}`).toUpperCase()}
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
      {picked === null || bands[0] === undefined ? null : (
        <g>
          <path d={`M${x(picked)} ${TOP}V${height - 28}`} stroke="#A6D9BC" strokeWidth="2" />
          <circle cx={x(picked)} cy={y(bands[0], settingAt(actual[0]!, picked) ?? bands[0].min)} r="5" fill="#A6D9BC" />
          <text x={x(picked) - 7} y={TOP + 14} textAnchor="end" fontFamily="Geist,sans-serif" fontSize="12" fontWeight="600" fill="#161512">{formatClock(picked)}</text>
        </g>
      )}
    </svg>
  );
}
