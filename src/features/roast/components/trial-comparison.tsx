import type { ReactNode } from "react";
import type { RoastRecord } from "../../../shared/api/contracts";
import { compatible, controlsAt, earlySteps, gridFor, observationBT, real, repeatReason, spread, targets, trajectory } from "../../../entities/run-sheet/trial";
import { diffRunSheet, formatClock } from "../../../entities/run-sheet/run-sheet";
import { reviewedSheet } from "../../../entities/run-sheet/execution";
import { dtrFraction, restDays, weightLossFraction } from "../../../entities/roast-log/maths";
import "./trial-comparison.css";

const shown = (value: number | null | undefined) => value == null ? "—" : String(+value.toFixed(2));
const clock = (value: number | null | undefined) => value == null ? "—" : formatClock(value);

// Preserve the two decimal places available on averages and spread.
function duration(seconds: number) {
  const [whole, fraction] = shown(seconds).split(".");
  return formatClock(Number(whole)) + (fraction ? "." + fraction : "");
}

/** What was typed in, confirmed or not. Only for showing in grey: every
 * calculation here still reads targets(), which keeps confirmed values only. */
function recorded(r: RoastRecord) {
  const positive = (value: number | null | undefined) => value != null && value > 0 ? value : null;
  const dryEnd = r.dryEndConflict ? null : positive(r.dryEndSeconds);
  const fc = positive(r.firstCrackSeconds), drop = positive(r.dropSeconds);
  const ordered = (dryEnd == null || fc == null || dryEnd < fc) &&
    (drop == null || ((fc == null || fc < drop) && (dryEnd == null || dryEnd < drop)));
  const loss = weightLossFraction(positive(r.chargeGrams), positive(r.roastedGrams));
  return {
    dryEndSeconds: ordered ? dryEnd : null, firstCrackSeconds: ordered ? fc : null, dropSeconds: ordered ? drop : null,
    maillardSeconds: ordered && dryEnd != null && fc != null ? fc - dryEnd : null,
    developmentSeconds: ordered && fc != null && drop != null ? drop - fc : null,
    firstCrackTempC: positive(r.firstCrackTempC), dropTempC: positive(r.dropTempC), chargeC: positive(r.chargeC),
    weightLossPct: loss == null ? null : loss * 100,
  };
}

function sample(r: RoastRecord) {
  const t = targets(r);
  const gain = t.dropTempC != null && t.firstCrackTempC != null ? t.dropTempC - t.firstCrackTempC : null;
  const rest = restDays(r.roastDate, r.cuppedOn);
  const e = r.evidence;
  const session = e?.session;
  const context = [session?.id, session?.position && "batch " + session.position,
    session?.previous && "after " + session.previous + (session.previousDropC != null ? ` (dropped at ${session.previousDropC} °C)` : ""),
    !session?.previous && session?.previousDropC != null && `last batch dropped at ${session.previousDropC} °C`,
    session?.gapSeconds != null && clock(session.gapSeconds) + " since last drop", session?.soak].filter(Boolean).join(" · ");
  const execution = e?.mode === "FOLLOWED" ? "Yes" : e?.mode === "CHANGED" ? "With changes" :
    reviewedSheet(e) && r.rows.length ? "Own sheet" : e?.mode === "PARTIAL" ? "Some known" : "Not recorded";
  const deviations = real(r) && reviewedSheet(e) && r.rows.length && r.sourceRows.length && r.sheet?.machine
    ? diffRunSheet(r.sourceRows, r.rows, r.sheet.machine.controls.map(c => ({ id: c.id, label: c.name }))).changes.length
    : null;
  const raw = recorded(r);
  const rawGain = raw.dropTempC != null && raw.firstCrackTempC != null ? raw.dropTempC - raw.firstCrackTempC : null;
  return { r, t, raw, rawGain, trace: trajectory(r), gain, rest, context, execution, deviations,
    score: real(r) && r.cuppedOn && rest != null ? r.score : null };
}
type Sample = ReturnType<typeof sample>;
type Cell = { node: ReactNode; empty: boolean };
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

function Repeatability({ group, points, leftOut }: { group: Sample[]; points: number[]; leftOut: string[] }) {
  const rests = new Set(group.filter(s => s.score != null).map(s => s.rest));
  const rows: Metric[] = [...metrics, ...points.map((bt): Metric => ["Time to " + bt + " °C", s => s.trace.valid.get(bt), "s"])];
  return <details open>
    <summary>How consistent · {group.length} matching roasts</summary>
    {leftOut.map(line => <p key={line}>{line}</p>)}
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
  // A roast with its own problem shows that problem, not the base roast's.
  const leftOut = new Map<string, string[]>();
  for (const s of samples) {
    const reason = repeatReason(s.r, s.r) ?? s.reason;
    if (reason !== null) leftOut.set(reason, [...leftOut.get(reason) ?? [], s.r.number]);
  }
  const points = gridFor(records);
  const group = samples.filter(s => s.reason === null);
  const heading = (title: string) => <thead><tr><th>{title}</th>{records.map(r => <th key={r.id}>{r.number}</th>)}</tr></thead>;
  const value = (confirmed: number | null | undefined, typed: number | null | undefined, show: (v: number) => string): Cell =>
    confirmed != null ? { node: show(confirmed), empty: false }
      : typed != null ? { node: <span className="unconfirmed" title="Rough or not checked">{show(typed)}</span>, empty: false }
        : { node: "—", empty: true };
  const text = (shownText: string): Cell => ({ node: shownText, empty: shownText === "—" });
  const m = (seconds: number) => formatClock(seconds);
  const groups: [string, [string, (s: typeof samples[number]) => Cell][]][] = [
    ["How it was roasted", [
      ["Session", s => text(s.context || "—")],
      ["Followed the plan", s => text([s.execution, s.r.evidence?.program,
        earlySteps(s.r.sourceRows, s.t.firstCrackTempC).length ? "FC came early, check steps" : ""].filter(Boolean).join(" · "))],
      ["Steps changed", s => text(shown(s.deviations))],
      ["Goal", s => text(s.r.sheet?.objective?.label ?? "—")],
      ["Charge BT · °C", s => value(real(s.r) && s.r.evidence?.states.chargeC === "CONFIRMED" ? s.r.chargeC : null, s.raw.chargeC, v => shown(v))],
    ]],
    ["Timeline · m:ss", [
      ["Drying", s => value(s.t.dryEndSeconds, s.raw.dryEndSeconds, m)],
      ["Maillard", s => value(s.t.maillardSeconds, s.raw.maillardSeconds, m)],
      ["First crack", s => value(s.t.firstCrackSeconds, s.raw.firstCrackSeconds, m)],
      ["Development", s => value(s.t.developmentSeconds, s.raw.developmentSeconds, m)],
      ["Drop", s => value(s.t.dropSeconds, s.raw.dropSeconds, m)],
    ]],
    ["Temperatures · °C", [
      ["First crack BT", s => value(s.t.firstCrackTempC, s.raw.firstCrackTempC, v => shown(v))],
      ["BT rise after FC", s => value(s.gain, s.rawGain, v => shown(v))],
      ["Drop BT", s => value(s.t.dropTempC, s.raw.dropTempC, v => shown(v))],
    ]],
    ["Result", [
      ["DTR · %", s => {
        const dtr = (fc: number | null, drop: number | null) => { const f = dtrFraction(fc, drop); return f == null ? null : f * 100; };
        return value(dtr(s.t.firstCrackSeconds, s.t.dropSeconds), dtr(s.raw.firstCrackSeconds, s.raw.dropSeconds), v => v.toFixed(1));
      }],
      ["Weight loss · %", s => value(s.t.weightLossPct, s.raw.weightLossPct, v => shown(v))],
      ["Agtron · bean / ground", ({ r }) => {
        const parts = (["bean", "ground"] as const).map(k => value(real(r) && r.evidence?.states[k] === "CONFIRMED" ? r.colour[k] : null, r.colour[k], v => shown(v)));
        return { node: <>{parts[0]!.node} / {parts[1]!.node}</>, empty: parts.every(p => p.empty) };
      }],
      ["Cupping score · points", s => text(shown(s.score))],
      ["Rest days", s => text(shown(s.rest))],
      ["Tasting", s => text(real(s.r) ? s.r.verdict ?? "—" : "—")],
    ]],
  ];
  const empty: string[] = [];
  const tables = groups.map(([title, rows]) => {
    const filled = rows.map(([name, read]) => [name, samples.map(read)] as const).filter(([name, cells]) => {
      if (cells.every(c => c.empty)) { empty.push(name.split(" · ")[0]!); return false; }
      return true;
    });
    return filled.length === 0 ? null : <div className="trial-scroll" key={title}><table>
      {heading(title)}
      <tbody>{filled.map(([name, cells]) => <tr key={name}><th scope="row">{name}</th>
        {cells.map((c, i) => <td key={samples[i]!.r.id}>{c.node}</td>)}</tr>)}</tbody>
    </table></div>;
  });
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
    {others.length === 0 && samples[0]!.context && <p>Session · {samples[0]!.context}</p>}
    {others.length > 0 && <>
      <h3>Roast comparison</h3>
      <p>Grey values are rough or not checked, so How consistent leaves them out. A dash means nothing was recorded.</p>
      {tables}
      {empty.length > 0 && <p className="trial-note">Nothing recorded yet for these roasts: {empty.join(", ")}. Each one shows as a row once a ticked roast has it.</p>}
      {group.length < 2 && <div className="trial-box">
        <strong>How consistent · needs 2 matching roasts</strong>
        {[...leftOut].map(([reason, numbers]) => <p key={reason}>Left out · {reason}: {numbers.join(", ")}</p>)}
        <p>Roasts match when they follow the same plan with Followed the plan picked, on the same batch size with the same goal, and the roaster's controls are checked on the Roasters page.</p>
      </div>}
      <p className="trial-note">A difference doesn't show the cause on its own. Scroll sideways for more roasts.</p>
    </>}
    {group.length >= 2 && <Repeatability group={group} points={checkpoints}
      leftOut={[...leftOut].map(([reason, numbers]) => `Left out · ${reason}: ${numbers.join(", ")}`)} />}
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
