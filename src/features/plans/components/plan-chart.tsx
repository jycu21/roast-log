import { useEffect, useState, type KeyboardEvent } from "react";
import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { heldSetting, milestoneOf } from "../../../entities/run-sheet/run-sheet";
import { bandLabel, bandsOf, bandY, panelName, stepPath, type SettingStep } from "../../../entities/run-sheet/setting-bands";
import { axisLabel, firstCrackIndex, kindOf, stepName } from "../lib/steps";
import { pickTicks } from "../lib/chart-ticks";

const SIDE = 14;
const TOP = 18;
/** The width drawn before the chart has measured its box, as on a desktop card. */
const FALLBACK = 720;

/**
 * The planned settings, one point per step in sheet order and equally spaced.
 * The x axis is step order, never time: a plan has no times to draw until it
 * is roasted. Guides from the grid show their held settings. The chart draws
 * at the width of its box, so the whole plan fits on a phone; labels that
 * would touch are left out, and every step stays selectable.
 */
export function PlanChart({ controls, rows, guides, selected, select, roasterId }: {
  controls: readonly RoasterControl[];
  rows: readonly RunSheetRow[];
  guides: ReadonlySet<string>;
  selected: string | null;
  select: (id: string) => void;
  roasterId: string;
}) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  useEffect(() => {
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0);
      if (next > 0) setMeasured(next);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);

  if (rows.length === 0 || controls.length === 0) return null;
  const width = measured ?? FALLBACK;
  const narrow = width < 520;
  const n = rows.length;
  const step = n > 1 ? (width - SIDE * 2) / (n - 1) : 0;
  const x = (i: number) => (n > 1 ? SIDE + i * step : width / 2);
  const held = controls.map((c) => rows.map((_, i) => heldSetting(rows, i, c.id)));
  const bands = bandsOf(controls, held.map((values) => values.filter((v): v is number => v !== null)),
    { top: TOP, first: narrow ? 56 : 72, rest: narrow ? 44 : 56, gap: 24 });
  const bottom = bands.at(-1)!.bottom;
  const height = bottom + 28;
  const crack = firstCrackIndex(rows);
  const turn = rows.findIndex((r) => kindOf(r) === "TP");
  const drop = rows.findIndex((r) => milestoneOf(r) === "DROP");
  const lines = held.map((values) => {
    const steps: SettingStep[] = [];
    values.forEach((value, i) => { if (value !== null && steps.at(-1)?.value !== value) steps.push({ from: i, value }); });
    return steps;
  });
  const labels = rows.map(axisLabel);
  const ticks = pickTicks(labels, rows.map((_, i) => x(i)), width,
    [rows.findIndex((r) => r.id === selected), 0, drop, crack, turn, n - 1].filter((i) => i >= 0));
  const hit = n > 1 ? step : width;
  const key = (id: string) => (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(id); }
  };

  return (
    <div className="plan-chart-scroll" ref={setBox}>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="group" aria-label="Planned settings in step order">
        {crack >= 0 && <rect x={Math.max(0, x(crack) - hit / 2)} y={TOP - 4} width={width - Math.max(0, x(crack) - hit / 2)} height={bottom - TOP + 8} fill="var(--lime-soft)" />}
        {turn >= 0 && <rect x={x(turn) - Math.min(8, hit / 2)} y={TOP - 4} width={Math.min(16, hit)} height={bottom - TOP + 8} fill="rgba(166,217,188,.6)" />}
        {rows.map((row, i) => (
          <path key={row.id} d={`M${x(i)} ${TOP - 4}V${bottom + 4}`} stroke={i === crack ? "#716845" : "rgba(82,169,127,.25)"}
            strokeDasharray={guides.has(row.id) || i === crack ? "3 3" : undefined} />
        ))}
        {rows.map((row, i) => row.id === selected
          ? <rect key={row.id} x={x(i) - Math.max(6, Math.min(11, hit / 2))} y={TOP - 4} width={Math.max(12, Math.min(22, hit))} height={bottom - TOP + 8} fill="var(--green-light)" opacity=".55" /> : null)}
        {bands.map((band, c) => {
          const panel = panelName(band.control, roasterId);
          return (
            <g key={band.control.id}>
              <text x="0" y={band.top - 7} className="plan-chart-band">{bandLabel(band.control).toUpperCase()}{panel ? ` · ${panel.toUpperCase()}` : ""}</text>
              <path d={`M0 ${band.bottom}H${width}`} stroke="var(--line)" />
              <path d={stepPath(lines[c]!, band, x, n - 1)} fill="none" stroke="var(--ink)" strokeWidth="2.5" />
              {rows.map((row, i) => {
                const value = held[c]![i];
                if (value == null || (row.settings[band.control.id] == null && row.id !== selected)) return null;
                return <circle key={row.id} cx={x(i)} cy={bandY(band, value)} r={row.id === selected ? 5 : narrow && n > 16 ? 2.5 : 3}
                  fill={row.id === selected ? "var(--green-hover)" : "var(--ink)"} />;
              })}
            </g>
          );
        })}
        {ticks.map(({ index, x: at }) => (
          <text key={rows[index]!.id} x={at} y={height - 8} textAnchor="middle" aria-hidden="true"
            className={rows[index]!.id === selected ? "plan-chart-axis on" : "plan-chart-axis"}>{labels[index]}</text>
        ))}
        {rows.map((row, i) => (
          <g key={row.id} role="button" tabIndex={0} aria-label={`Select ${stepName(row)}`} aria-pressed={row.id === selected}
            className="plan-chart-point" onClick={() => select(row.id)} onKeyDown={key(row.id)}>
            <rect x={x(i) - hit / 2} y="0" width={hit} height={height} fill="transparent" />
          </g>
        ))}
      </svg>
    </div>
  );
}
