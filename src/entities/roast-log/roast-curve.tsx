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

interface ChartProps {
  samples: CurveSample[];
  roast: CurveProps["roast"];
  index: number;
  setIndex: (index: number) => void;
  full: boolean;
  setFull: (full: boolean) => void;
}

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

  const left = 36, right = Math.max(width, 120) - 9, height = Math.min(600, Math.max(270, width * .57));
  const end = roast.dropSeconds === last + 1 ? last + 1 : last;
  const x = useCallback((seconds: number) => left + (right - left) * seconds / end, [right, end]);
  const step = Math.max(1, Math.ceil(end * 47 / (right - left) / 60)) * 60;
  const ticks = Array.from({ length: Math.ceil(end / step) }, (_, i) => i * step).filter(s => right - x(s) > 44);
  const marks = [
    { at: roast.dryEndSeconds, label: "Yellow" }, { at: roast.firstCrackSeconds, label: "FC" },
  ];
  const bands = useMemo(() => {
    const rates = samples.flatMap(s => [s.ibtsRor, s.probeRor]);
    const low = full ? Math.floor(Math.min(-10, ...rates) / 10) * 10 : -10;
    const high = full ? Math.ceil(Math.max(40, ...rates) / 10) * 10 : 40;
    const topTemp = Math.ceil(Math.max(220, ...samples.map(s => Math.max(s.ibts, s.probe))) / 50) * 50;
    return [
      { key: "temp", title: "°C", top: 25, bottom: height * .57, low: 0, high: topTemp, unit: 50 },
      { key: "rate", title: "RoR", top: height * .57 + 32, bottom: height - 24, low, high,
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
  }, [samples, full, x, height]);

  function inspect(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const seconds = ((event.clientX - rect.left) * width / rect.width - left) / (right - left) * end;
    setIndex(Math.max(0, Math.min(last, Math.round(seconds))));
  }

  return (
    <div ref={box}>
      <div className="curve-readings">
        <div><strong>{clockText(index)}</strong><span>P{sample.power} · F{sample.fan} · D{sample.drum}</span></div>
        {sensors.map(sensor => (
          <div key={sensor.temp} style={{ color: sensor.color }}>
            <b>{sensor.label}</b><strong>{sample[sensor.temp].toFixed(2)}°C</strong>
            <span>{sample[sensor.rate].toFixed(2)} °C/min</span>
          </div>
        ))}
      </div>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="slider" tabIndex={0}
        aria-label="Roast curve time" aria-valuemin={0} aria-valuemax={last} aria-valuenow={index}
        aria-valuetext={`${clockText(index)}, IBTS ${sample.ibts} °C, bean probe ${sample.probe} °C, rates ${sample.ibtsRor} and ${sample.probeRor} °C per minute`}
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
