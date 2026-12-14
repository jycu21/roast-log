import type { RoastRecord } from "../../../shared/api/contracts";
import { compatible, controlsAt, earlySteps, gridFor, observationBT, real, repeatReason, spread, targets, trajectory } from "../../../entities/run-sheet/trial";
import { diffRunSheet, formatClock } from "../../../entities/run-sheet/run-sheet";
import { reviewedSheet } from "../../../entities/run-sheet/execution";
import { restDays } from "../../../entities/roast-log/maths";
import "./trial-comparison.css";

const shown = (value: number | null | undefined) => value == null ? "—" : String(+value.toFixed(2));
const clock = (value: number | null | undefined) => value == null ? "—" : formatClock(value);

// Preserve the two decimal places available on averages and spread.
function duration(seconds: number) {
  const [whole, fraction] = shown(seconds).split(".");
  return formatClock(Number(whole)) + (fraction ? "." + fraction : "");
}

function sample(r: RoastRecord) {
  const t = targets(r);
  const gain = t.dropTempC != null && t.firstCrackTempC != null ? t.dropTempC - t.firstCrackTempC : null;
  const rest = restDays(r.roastDate, r.cuppedOn);
  const e = r.evidence;
  const session = e?.session;
  const context = [session?.id, session?.position && "#" + session.position, session?.previous && "after " + session.previous,
    session?.previousDropC != null && session.previousDropC + " °C previous drop",
    session?.gapSeconds != null && clock(session.gapSeconds) + " gap", session?.soak].filter(Boolean).join(" · ");
  const execution = e?.mode === "FOLLOWED" ? "Yes" : e?.mode === "CHANGED" ? "With changes" :
    reviewedSheet(e) && r.rows.length ? "Own sheet" : e?.mode === "PARTIAL" ? "Some known" : "Don't know";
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
  ["First crack BT", s => s.t.firstCrackTempC, "°C"],
  ["Development", s => s.t.developmentSeconds, "s"],
  ["BT rise after FC", s => s.gain, "°C"],
  ["Drop", s => s.t.dropSeconds, "s"],
  ["Drop BT", s => s.t.dropTempC, "°C"],
  ["Weight loss", s => s.t.weightLossPct, "%"],
  ["Cupping score", s => s.score, "points"],
];

function Repeatability({ group, points }: { group: Sample[]; points: number[] }) {
  if (group.length < 2) return <p>Tick at least one other roast of this same plan to see how consistent they are. Both need Followed the plan, the same roaster size and goal, and controls checked on the Roasters page.</p>;
  const rests = new Set(group.filter(s => s.score != null).map(s => s.rest));
  const rows: Metric[] = [...metrics, ...points.map((bt): Metric => ["Time to " + bt + " °C", s => s.trace.valid.get(bt), "s"])];
  return <details open>
    <summary>How consistent · {group.length} matching roasts</summary>
    <p>Uses the ticked roasts with the same setup, goal and plan. Each line only uses Exact readings. Spread is how far a roast usually lands from the average. Some of it can come from batch order in a session.</p>
    <div className="trial-scroll"><table>
      <thead><tr>{["Measure", "Roasts", "Average", "Low–high", "Range", "Spread"].map(x => <th key={x}>{x}</th>)}</tr></thead>
      <tbody>{rows.map(([name, read, unit]) => {
        const stat = spread(group.map(read));
        if (!stat || (unit === "points" && rests.size > 1)) return null;
        const display = unit === "s" ? duration : shown;
        return <tr key={name}><th scope="row">{name} · {unit === "s" ? "m:ss" : unit}</th><td>{stat.n}</td><td>{display(stat.mean)}</td>
          <td>{display(stat.low)}–{display(stat.high)}</td><td>{display(stat.high - stat.low)}</td><td>{display(stat.sd)}</td></tr>;
      })}</tbody>
    </table></div>
    <p>A line shows once 2 roasts have it. Scores only show when every roast was tasted after the same rest days.</p>
  </details>;
}

export function TrialComparison({ roast, others }: { roast: RoastRecord; others: RoastRecord[] }) {
  const records = [roast, ...others];
  const samples = records.map(r => ({ ...sample(r), reason: repeatReason(roast, r) }));
  const points = gridFor(records);
  const group = samples.filter(s => s.reason === null);
  const heading = (title: string) => <thead><tr><th>{title}</th>{records.map(r => <th key={r.id}>{r.number}</th>)}</tr></thead>;
  const line = (name: string, read: (s: typeof samples[number]) => string) => <tr key={name}><th scope="row">{name}</th>
    {samples.map(s => <td key={s.r.id}>{read(s)}</td>)}</tr>;
  const rising = (s: Sample, bt: number) => {
    if (s.trace.conflicts.has(bt)) return "Out of order";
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
    <p>A dash means missing, not checked, or a different setup. A difference doesn't show the cause on its own. Scroll sideways for more roasts.</p>
    <p>Same setup means same lot, roaster size, BT probe and controls, with controls checked against the roaster.</p>
    <div className="trial-scroll"><table>
      {heading("Outcome")}
      <tbody>
        {line("Session", s => s.context || "—")}
        {line("Followed the plan", s => [s.execution, s.r.evidence?.program,
          earlySteps(s.r.sourceRows, s.t.firstCrackTempC).length ? "FC came early, check steps" : ""].filter(Boolean).join(" · "))}
        {line("Steps changed", s => shown(s.deviations))}
        {line("Actual charge BT · °C", s => real(s.r) && s.r.evidence?.states.chargeC === "CONFIRMED" ? shown(s.r.chargeC) : "—")}
        {line("Setup", s => compatible(roast, s.r) ? "Same" : "Reference only")}
        {line("Goal", s => s.r.sheet?.objective?.label ?? "—")}
        {others.length > 0 && line("How consistent", s => s.reason ?? (group.length > 1 ? "Included" : "Needs another match"))}
        {metrics.map(([name, read, unit]) => line(name + (unit === "s" ? " · m:ss" : " · " + unit), s =>
          unit === "s" ? clock(read(s)) : shown(read(s))))}
        {line("Agtron · bean / ground", ({ r }) => (["bean", "ground"] as const)
          .map(k => real(r) && r.evidence?.states[k] === "CONFIRMED" ? shown(r.colour[k]) : "—").join(" / "))}
        {line("Rest days", s => shown(s.rest))}
        {line("Tasting", s => real(s.r) ? s.r.verdict ?? "—" : "—")}
      </tbody>
    </table></div>
    <Repeatability group={group} points={checkpoints} />
    <details open={checkpoints.length > 0}>
      <summary>Time to each BT and rate of rise</summary>
      <p>≈ means rough. Rate of rise needs 2 Exact times. It's the average over the whole gap, so it won't match the RoR on the roaster screen at any one moment. A rough time can throw off a short gap.</p>
      <div className="trial-scroll"><table>
        {heading("Time to BT · m:ss")}
        <tbody>{intervalPoints.map(bt => line(bt + " °C", s => rising(s, bt)))}</tbody>
      </table></div>
      <div className="trial-scroll"><table>
        {heading("Rate of rise · °C per 30 s")}
        <tbody>{observationBT.slice(1).map((to, i) => {
          const from = observationBT[i]!;
          return line(from + "–" + to + " °C", s => shown(s.trace.average(from, to)));
        })}</tbody>
      </table></div>
    </details>
    {controls && <details>
      <summary>Settings at each BT</summary>
      <p>{controls.map(c => c.name + " " + c.unit).join(" / ")}. From the plan steps you followed, including held settings. Changes you added under Extra readings show in their own table. Stops at first crack, or at a step with no clear BT.</p>
      {observedBT.length > 0 && <div className="trial-scroll"><table>
        {heading("Changes you added")}
        <tbody>{observedBT.map(bt => line(bt + " °C", s => observed(s, bt)))}</tbody>
      </table></div>}
      <div className="trial-scroll"><table>
        {heading("Settings followed")}
        <tbody>{points.map(bt => line(bt + " °C", s => control(s, bt)))}</tbody>
      </table></div>
    </details>}
  </div>;
}
