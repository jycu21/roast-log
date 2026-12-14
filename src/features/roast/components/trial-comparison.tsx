import type { RoastRecord } from "../../../shared/api/contracts";
import { compatible, controlsAt, earlySteps, gridFor, observationBT, real, repeats, spread, targets, trajectory } from "../../../entities/run-sheet/trial";
import { diffRunSheet, formatClock } from "../../../entities/run-sheet/run-sheet";
import { reviewedSheet } from "../../../entities/run-sheet/execution";
import { restDays } from "../../../entities/roast-log/maths";
import "./trial-comparison.css";

const shown = (value: number | null | undefined) => value == null ? "—" : String(+value.toFixed(2));
const clock = (value: number | null | undefined) => value == null ? "—" : formatClock(value);

function sample(r: RoastRecord) {
  const t = targets(r);
  const gain = t.dropTempC != null && t.firstCrackTempC != null ? t.dropTempC - t.firstCrackTempC : null;
  const rest = restDays(r.roastDate, r.cuppedOn);
  const e = r.evidence;
  const session = e?.session;
  const context = [session?.id, session?.position && "#" + session.position, session?.previous && "after " + session.previous,
    session?.previousDropC != null && session.previousDropC + " °C previous drop",
    session?.gapSeconds != null && session.gapSeconds + " s gap", session?.soak].filter(Boolean).join(" · ");
  const execution = e?.mode === "FOLLOWED" ? "Followed" : e?.mode === "CHANGED" ? "Changed" :
    reviewedSheet(e) && r.rows.length ? "Manual" : e?.mode === "PARTIAL" ? "Partial" : "Unknown";
  const deviations = real(r) && reviewedSheet(e) && r.rows.length && r.sourceRows.length && r.sheet?.machine
    ? diffRunSheet(r.sourceRows, r.rows, r.sheet.machine.controls.map(c => ({ id: c.id, label: c.name }))).changes.length
    : null;
  return { r, t, trace: trajectory(r), gain, rest, context, execution, deviations,
    score: real(r) && r.cuppedOn && rest != null ? r.score : null };
}
type Sample = ReturnType<typeof sample>;
type Metric = [string, (s: Sample) => number | null | undefined, ("s" | "°C" | "%" | "points")];

const metrics: Metric[] = [
  ["Drying", s => s.t.dryEndSeconds, "s"],
  ["Maillard", s => s.t.maillardSeconds, "s"],
  ["First crack", s => s.t.firstCrackSeconds, "s"],
  ["FC temperature", s => s.t.firstCrackTempC, "°C"],
  ["Development", s => s.t.developmentSeconds, "s"],
  ["Development gain", s => s.gain, "°C"],
  ["Drop", s => s.t.dropSeconds, "s"],
  ["Drop temperature", s => s.t.dropTempC, "°C"],
  ["Weight loss", s => s.t.weightLossPct, "%"],
  ["Cupping score", s => s.score, "points"],
];

function Repeatability({ group, points }: { group: Sample[]; points: number[] }) {
  if (group.length < 2) return <p>To measure repeatability, select at least two confirmed runs of this same reference in one verified slot.</p>;
  const rests = new Set(group.filter(s => s.score != null).map(s => s.rest));
  const rows: Metric[] = [...metrics, ...points.map((bt): Metric => ["Time to " + bt + " °C", s => s.trace.valid.get(bt), "s"])];
  return <details open>
    <summary>Repeatability · {group.length} matching roasts</summary>
    <p>Only selected runs matching the current roast’s verified setup, objective and followed plan. Each measure uses its own confirmed readings. SD is the sample standard deviation. Variation can include session effects.</p>
    <div className="trial-scroll"><table>
      <thead><tr>{["Measure", "Runs", "Mean", "Min–max", "Range", "SD"].map(x => <th key={x}>{x}</th>)}</tr></thead>
      <tbody>{rows.map(([name, read, unit]) => {
        const stat = spread(group.map(read));
        if (!stat || (unit === "points" && rests.size > 1)) return null;
        return <tr key={name}><th scope="row">{name} · {unit}</th><td>{stat.n}</td><td>{shown(stat.mean)}</td>
          <td>{shown(stat.low)}–{shown(stat.high)}</td><td>{shown(stat.high - stat.low)}</td><td>{shown(stat.sd)}</td></tr>;
      })}</tbody>
    </table></div>
    <p>Only measures with two or more readings appear. Scores require equal rest days. Check tasting methods before interpreting differences.</p>
  </details>;
}

export function TrialComparison({ roast, others }: { roast: RoastRecord; others: RoastRecord[] }) {
  const records = [roast, ...others];
  const samples = records.map(sample);
  const points = gridFor(records);
  const group = repeats(records);
  const heading = (title: string) => <thead><tr><th>{title}</th>{records.map(r => <th key={r.id}>{r.number}</th>)}</tr></thead>;
  const line = (name: string, read: (s: Sample) => string) => <tr key={name}><th scope="row">{name}</th>
    {samples.map(s => <td key={s.r.id}>{read(s)}</td>)}</tr>;
  const rising = (s: Sample, bt: number) => {
    if (s.trace.conflicts.has(bt)) return "Check time";
    const time = s.trace.valid.get(bt), estimate = s.trace.estimates.get(bt);
    return time != null ? clock(time) : estimate != null ? "≈ " + clock(estimate) : "—";
  };
  const control = (s: Sample, bt: number) => {
    if (!compatible(roast, s.r)) return "—";
    const settings = controlsAt(s.r, bt);
    const order = s.r.sheet?.machine?.controls;
    if (!settings || !order || !controls) return "—";
    return controls.map(c => shown(settings[order.findIndex(other => c.id === other.id)])).join(" / ");
  };
  const checkpoints = points.filter(bt => samples.some(s => rising(s, bt) !== "—"));
  const intervalPoints = points.filter(bt => observationBT.includes(bt) || checkpoints.includes(bt));
  const controls = roast.sheet?.machine?.controls;
  const observed = (s: Sample, bt: number) => {
    if (!real(s.r) || !compatible(roast, s.r)) return "—";
    return s.r.evidence?.observations.filter(o => o.btC === bt && o.crossing === "RISING" && o.value != null && o.controlId)
      .map(o => [controls?.find(c => c.id === o.controlId)?.name ?? o.controlId,
        (o.state === "ESTIMATED" ? "≈ " : "") + shown(o.value), o.seconds != null ? clock(o.seconds) : ""].join(" "))
      .join(" · ") || "—";
  };
  const observedBT = points.filter(bt => samples.some(s => observed(s, bt) !== "—"));
  return <div className="trial-report">
    <h3>Roast comparison</h3>
    <p>A dash means the value is missing, not confirmed or not comparable. A difference alone does not show the cause. Scroll across to see more batches.</p>
    <div className="trial-scroll"><table>
      {heading("Outcome")}
      <tbody>
        {line("Session", s => s.context || "—")}
        {line("Sheet followed", s => [s.execution, s.r.evidence?.program,
          earlySteps(s.r.sourceRows, s.t.firstCrackTempC).length ? "Review early FC" : ""].filter(Boolean).join(" · "))}
        {line("Sheet changes", s => shown(s.deviations))}
        {line("Actual charge · °C", s => real(s.r) && s.r.evidence?.states.chargeC === "CONFIRMED" ? shown(s.r.chargeC) : "—")}
        {line("Setup", s => compatible(roast, s.r) ? "Compatible" : "Context only")}
        {line("Objective", s => s.r.sheet?.objective?.label ?? "—")}
        {metrics.map(([name, read, unit]) => line(name + (unit === "s" ? " · m:ss" : " · " + unit), s =>
          unit === "s" ? clock(read(s)) : shown(read(s))))}
        {line("Agtron · bean / ground", ({ r }) => (["bean", "ground"] as const)
          .map(k => real(r) && r.evidence?.states[k] === "CONFIRMED" ? shown(r.colour[k]) : "—").join(" / "))}
        {line("Rest days", s => shown(s.rest))}
        {line("Tasting", s => real(s.r) ? s.r.verdict ?? "—" : "—")}
      </tbody>
    </table></div>
    {others.length > 0 && <Repeatability group={samples.filter(s => group.includes(s.r))} points={checkpoints} />}
    <details open={checkpoints.length > 0}>
      <summary>Rising BT · time from charge and averages between temperatures</summary>
      <p>≈ Estimated. An average needs two confirmed rising times. It covers the whole gap between them, so it is not the RoR the controller shows at a moment. Unsure times can throw off short gaps.</p>
      <div className="trial-scroll"><table>
        {heading("Rising BT · m:ss")}
        <tbody>{intervalPoints.map(bt => line(bt + " °C", s => rising(s, bt)))}</tbody>
      </table></div>
      <div className="trial-scroll"><table>
        {heading("Average · °C/30 s")}
        <tbody>{observationBT.slice(1).map((to, i) => {
          const from = observationBT[i]!;
          return line(from + "–" + to + " °C", s => shown(s.trace.average(from, to)));
        })}</tbody>
      </table></div>
    </details>
    {controls && <details>
      <summary>BT settings · reviewed instructions</summary>
      <p>{controls.map(c => c.name + " " + c.unit).join(" / ")}. Includes holds in the reviewed sheet. These are operator-confirmed instructions. Observed interventions are recorded separately. Alignment stops at first crack or an ambiguous trigger.</p>
      {observedBT.length > 0 && <div className="trial-scroll"><table>
        {heading("Observed changes")}
        <tbody>{observedBT.map(bt => line(bt + " °C", s => observed(s, bt)))}</tbody>
      </table></div>}
      <div className="trial-scroll"><table>
        {heading("Reviewed settings")}
        <tbody>{points.map(bt => line(bt + " °C", s => control(s, bt)))}</tbody>
      </table></div>
    </details>}
  </div>;
}
