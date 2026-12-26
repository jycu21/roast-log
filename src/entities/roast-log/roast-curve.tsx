import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Maximize2, X } from "lucide-react";
import { attachmentContentPath, type RoastSummary } from "../../shared/api/contracts";
import { clockText } from "./display";
import { parseRoasTime, type CurveSample } from "./roastime";
import "./roast-curve.css";

type CurveProps = {
  roast: Pick<RoastSummary, "number" | "curveCsvId" | "dryEndSeconds" | "firstCrackSeconds" | "dropSeconds">;
  children: ReactNode;
  allowPhotos?: boolean;
};

export function RoastCurve(props: CurveProps) {
  const id = props.roast.curveCsvId;
  return id ? <AttachedCurve key={id} {...props} url={attachmentContentPath(id)} /> : props.children;
}

function AttachedCurve({ roast, url, children, allowPhotos }: CurveProps & { url: string }) {
  const [data, setData] = useState<CurveSample[] | null>();
  const [photos, setPhotos] = useState(false);
  const [cursor, setCursor] = useState<number>();
  const [full, setFull] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { signal: controller.signal })
      .then(async response => response.ok ? parseRoasTime(await response.text()) : null)
      .then(setData, () => { if (!controller.signal.aborted) setData(null); });
    return () => controller.abort();
  }, [url]);

  if (data === undefined) return <div className="curve-loading" role="status">Loading curve…</div>;
  if (!data) return children;
  const chart = <Chart samples={data} roast={roast} index={cursor ?? data.length - 1} setIndex={setCursor} full={full} setFull={setFull} />;
  return (
    <div className="rt-curve">
      {photos ? children : chart}
      <div className="curve-actions">
        {allowPhotos && <button type="button" onClick={() => setPhotos(!photos)}>{photos ? "Show curve" : "Photos"}</button>}
        <a href={url} download>Download CSV</a>
        {!photos && <button type="button" onClick={() => dialog.current?.showModal()}><Maximize2 size={15} /> Expand curve</button>}
      </div>
      <dialog ref={dialog} aria-label="Expanded roast curve">
        <div className="curve-actions">
          <strong>{roast.number} · RoasTime</strong>
          <button type="button" onClick={() => dialog.current?.close()}><X size={18} /> Close</button>
        </div>
        {chart}
      </dialog>
    </div>
  );
}

const sensors = [
  { label: "IBTS", temp: "ibts", rate: "ibtsRor", color: "var(--rt-ibts)" },
  { label: "Bean probe", temp: "probe", rate: "probeRor", color: "var(--rt-probe)" },
] as const;

const controls = [
  { key: "power", short: "P", label: "POWER", color: "var(--rt-power)", hue: 272, sat: 46, max: 9, lightLow: 60, lightHigh: 42 },
  { key: "fan", short: "F", label: "FAN", color: "var(--rt-fan)", hue: 232, sat: 52, max: 12, lightLow: 58, lightHigh: 38 },
  { key: "drum", short: "D", label: "DRUM", color: "var(--rt-drum)", hue: 199, sat: 82, max: 9, lightLow: 54, lightHigh: 40 },
] as const;

type ControlSpec = (typeof controls)[number];
type ControlKey = ControlSpec["key"];

interface ControlSegment {
  start: number;
  end: number;
  value: number;
}

/** Contiguous time spans where a setting stayed constant, as in RoasTime's control bars. */
function controlSegments(samples: readonly CurveSample[], key: ControlKey, endSeconds: number): ControlSegment[] {
  if (samples.length === 0) return [];
  const segments: ControlSegment[] = [];
  let start = samples[0]!.seconds;
  let value = samples[0]![key];
  for (let i = 1; i < samples.length; i += 1) {
    const s = samples[i]!;
    if (s[key] !== value) {
      segments.push({ start, end: s.seconds, value });
      start = s.seconds;
      value = s[key];
    }
  }
  segments.push({ start, end: endSeconds, value });
  return segments;
}

function segmentFill(spec: ControlSpec, value: number): string {
  const ratio = Math.max(0, Math.min(1, value / spec.max));
  const lightness = spec.lightLow - ratio * (spec.lightLow - spec.lightHigh);
  return `hsl(${spec.hue} ${spec.sat}% ${lightness.toFixed(1)}%)`;
}

interface ChartProps {
  samples: CurveSample[];
  roast: CurveProps["roast"];
  index: number;
  setIndex: (index: number) => void;
  full: boolean;
  setFull: (full: boolean) => void;
}

const CTRL_ROW_H = 18;
const CTRL_ROW_GAP = 3;
const CTRL_BLOCK_H = controls.length * CTRL_ROW_H + (controls.length - 1) * CTRL_ROW_GAP;

function Chart({ samples, roast, index, setIndex, full, setFull }: ChartProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);
  const last = samples.length - 1;
  const sample = samples[index]!;
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.max(120, Math.round(entry.contentRect.width)));
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const left = 44, right = Math.max(width, 120) - 9, height = Math.min(700, Math.max(380, Math.round(width * .74)));
  const end = roast.dropSeconds === last + 1 ? last + 1 : last;
  const x = useCallback((seconds: number) => left + (right - left) * seconds / end, [right, end]);
  const step = Math.max(1, Math.ceil(end * 47 / (right - left) / 60)) * 60;
  const ticks = Array.from({ length: Math.ceil(end / step) }, (_, i) => i * step).filter(s => right - x(s) > 44);
  const marks = [
    { at: roast.dryEndSeconds, label: "Yellow" }, { at: roast.firstCrackSeconds, label: "FC" },
  ];
  const { bands, controlBand } = useMemo(() => {
    const rates = samples.flatMap(s => [s.ibtsRor, s.probeRor]);
    const low = full ? Math.floor(Math.min(-10, ...rates) / 10) * 10 : -10;
    const high = full ? Math.ceil(Math.max(40, ...rates) / 10) * 10 : 40;
    const topTemp = Math.ceil(Math.max(220, ...samples.map(s => Math.max(s.ibts, s.probe))) / 50) * 50;
    const ctrlBottom = height - 24;
    const ctrlTop = ctrlBottom - CTRL_BLOCK_H;
    const rorBottom = ctrlTop - 16;
    const tempBottom = Math.round(25 + (rorBottom - 53) * 0.62);
    const metricBands = [
      { key: "temp", title: "°C", top: 25, bottom: tempBottom, low: 0, high: topTemp, unit: 50 },
      { key: "rate", title: "RoR", top: tempBottom + 28, bottom: rorBottom, low, high,
        unit: Math.ceil((high - low) / 50) * 10 },
    ].map(band => {
      const y = (v: number) => band.bottom - (v - band.low) / (band.high - band.low) * (band.bottom - band.top);
      const lines = Array.from({ length: Math.floor(band.high / band.unit) - Math.ceil(band.low / band.unit) + 1 },
        (_, i) => (Math.ceil(band.low / band.unit) + i) * band.unit);
      const paths = sensors.map(sensor => {
        const key = band.key === "temp" ? sensor.temp : sensor.rate;
        const points = samples.map(s => x(s.seconds).toFixed(2) + "," + y(s[key]).toFixed(2)).join(" ");
        return { key, points, color: sensor.color };
      });
      return { ...band, y, lines, paths };
    });

    const rows = controls.map((spec, rowIndex) => ({
      spec,
      y: ctrlTop + rowIndex * (CTRL_ROW_H + CTRL_ROW_GAP),
      segments: controlSegments(samples, spec.key, end),
    }));

    return {
      bands: metricBands,
      controlBand: { top: ctrlTop, bottom: ctrlBottom, rows },
    };
  }, [samples, full, x, height, end]);

  function inspect(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const seconds = ((event.clientX - rect.left) * width / rect.width - left) / (right - left) * end;
    setIndex(Math.max(0, Math.min(last, Math.round(seconds))));
  }

  return (
    <div ref={box}>
      <div className="curve-readings">
        <div>
          <strong>{clockText(index)}</strong>
          <span className="curve-settings">
            {controls.map((c, i) => (
              <span key={c.key} style={{ color: c.color }}>
                {i > 0 && <span className="sep">· </span>}
                {c.short}{sample[c.key]}
              </span>
            ))}
          </span>
        </div>
        {sensors.map(sensor => (
          <div key={sensor.temp} style={{ color: sensor.color }}>
            <b>{sensor.label}</b><strong>{sample[sensor.temp].toFixed(2)}°C</strong>
            <span>{sample[sensor.rate].toFixed(2)} °C/min</span>
          </div>
        ))}
      </div>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="slider" tabIndex={0}
        aria-label="Roast curve time" aria-valuemin={0} aria-valuemax={last} aria-valuenow={index}
        aria-valuetext={`${clockText(index)}, IBTS ${sample.ibts} °C, bean probe ${sample.probe} °C, rates ${sample.ibtsRor} and ${sample.probeRor} °C per minute, power ${sample.power}, fan ${sample.fan}, drum ${sample.drum}`}
        onPointerDown={inspect} onPointerMove={inspect}
        onKeyDown={event => {
          const moves: Record<string, number> = { Home: 0, End: last, ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1 };
          const next = moves[event.key];
          if (typeof next === "number") { event.preventDefault(); setIndex(Math.min(last, Math.max(0, next))); }
        }}>
        {bands.map(({ key, title, top, bottom, y, lines, paths }) => (
          <g key={key}>
            <clipPath id={id + key}><rect x={left} y={top} width={right - left} height={bottom - top} /></clipPath>
            <text x={1} y={top - 12}>{title}</text>
            {lines.map(v => (
              <g key={v}>
                <text x={left - 8} y={y(v) + 4} textAnchor="end">{v}</text>
                <path d={`M${left} ${y(v)}H${right}`} stroke={v ? "var(--line-soft)" : "var(--line)"} />
              </g>
            ))}
            {ticks.map(t => <path key={t} d={`M${x(t)} ${top}V${bottom}`} stroke="var(--line-soft)" />)}
            {marks.map(({ at, label }) => at === null || at > end ? null : (
              <g key={label}>
                <path d={`M${x(at)} ${top}V${bottom}`} stroke="var(--muted)" strokeDasharray="3 3" />
                {key === "temp" && <text x={x(at)} y={top - 11} textAnchor={x(at) > right - 42 ? "end" : "middle"}>{label} {clockText(at)}</text>}
              </g>
            ))}
            <g clipPath={`url(#${id + key})`}>
              {paths.map(p => <polyline key={p.key} points={p.points} fill="none" stroke={p.color} strokeWidth={key === "temp" ? 2.3 : 1.7} />)}
            </g>
            <path d={`M${x(index)} ${top}V${bottom}`} stroke="var(--ink)" opacity={.55} />
            {paths.map(p => y(sample[p.key]) < top || y(sample[p.key]) > bottom ? null :
              <circle key={p.key} cx={x(index)} cy={y(sample[p.key])} r={4} fill={p.color} stroke="var(--card)" />)}
          </g>
        ))}
        <g data-band="controls">
          {controlBand.rows.map(({ spec, y, segments }) => (
            <g key={spec.key} data-control={spec.key}>
              <text x={left - 8} y={y + CTRL_ROW_H / 2 + 3.5} textAnchor="end" className="ctrl-row-lbl">{spec.label}</text>
              {segments.map(seg => {
                const x1 = x(seg.start);
                const x2 = x(seg.end);
                const segW = Math.max(0, x2 - x1);
                return (
                  <g key={`${spec.key}-${seg.start}`}>
                    <rect x={x1} y={y} width={segW} height={CTRL_ROW_H} fill={segmentFill(spec, seg.value)}
                      stroke="var(--card)" strokeWidth={1} />
                    {segW >= 22 && (
                      <text x={x1 + segW / 2} y={y + CTRL_ROW_H / 2 + 3.5} textAnchor="middle" className="ctrl-seg-lbl">
                        {spec.short}{seg.value}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          <path d={`M${x(index)} ${controlBand.top}V${controlBand.bottom}`} stroke="var(--card)" strokeWidth={2.4} opacity={.85} />
          <path d={`M${x(index)} ${controlBand.top}V${controlBand.bottom}`} stroke="var(--ink)" strokeWidth={1} opacity={.75} />
        </g>
        {ticks.map(t => <text key={t} x={x(t)} y={height - 5} textAnchor="middle">{clockText(t)}</text>)}
        <text x={right} y={height - 5} textAnchor="end">{clockText(end)}</text>
      </svg>
      <div className="curve-actions">
        <span>{roast.dropSeconds === end ? "Drop" : "End"} {clockText(end)}</span>
        <button type="button" aria-pressed={full} onClick={() => setFull(!full)}>{full ? "Focus RoR" : "Show full RoR"}</button>
      </div>
    </div>
  );
}
