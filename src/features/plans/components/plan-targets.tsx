import { useState } from "react";
import type { PlanTargets, RoastSummary, RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { TARGET_MOMENTS, history, outsideHistory, rangeText, type TargetMoment } from "../../../entities/run-sheet/targets";
import { formatClock } from "../../../entities/run-sheet/run-sheet";
import { adjustRange } from "../lib/steps";

export type TargetText = Record<TargetMoment, { low: string; high: string }>;

export const targetTextOf = (targets: PlanTargets | undefined): TargetText =>
  Object.fromEntries(TARGET_MOMENTS.map(([key]) => {
    const range = targets?.[key];
    return [key, { low: range ? formatClock(range.low) : "", high: range ? formatClock(range.high) : "" }];
  })) as TargetText;

/** m:ss, or whole seconds. */
const seconds = (text: string): number | null => {
  const t = text.trim();
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return /^\d{1,4}$/.test(t) ? Number(t) : null;
};

/** The targets as typed, and the moments whose typing can't be used. */
export const parseTargets = (text: TargetText): { targets: PlanTargets; bad: string[] } => {
  const targets: PlanTargets = {};
  const bad: string[] = [];
  for (const [key, label] of TARGET_MOMENTS) {
    const { low, high } = text[key];
    if (low.trim() === "" && high.trim() === "") continue;
    const a = seconds(low), b = seconds(high);
    if (a === null || b === null || a > b) bad.push(label);
    else targets[key] = { low: a, high: b };
  }
  return { targets, bad };
};

export function TargetsCard({ text, setText, roasts, lotId, roasterId, slotId, grams, maxDropC, locked }: {
  text: TargetText; setText: (next: TargetText) => void; roasts: readonly RoastSummary[];
  lotId: string; roasterId: string; slotId: string | null; grams: number | null; maxDropC: number | null; locked: boolean;
}) {
  const seen = history(roasts, { lotId, roasterId, slotId, grams });
  const { targets } = parseTargets(text);
  const warnings = TARGET_MOMENTS.flatMap(([key, label]) => {
    const range = targets[key];
    const line = range ? outsideHistory(label, range, seen[key]) : null;
    return line ? [line] : [];
  });
  const edit = (key: TargetMoment, end: "low" | "high", value: string) => setText({ ...text, [key]: { ...text[key], [end]: value } });
  return (
    <section className="card plan-card" aria-labelledby="plan-targets">
      <div className="plan-hd"><h2 id="plan-targets">Targets</h2></div>
      <p className="plan-note">The ranges you're aiming for, in m:ss. Leave a row blank for no target.</p>
      <div style={{ overflowX: "auto" }}>
        <table aria-label="Targets" style={{ width: "100%", minWidth: 460, borderCollapse: "collapse" }}>
          <thead><tr>
            <th className="th">Moment</th><th className="th">Your target</th>
            <th className="th">Earlier roasts{grams === null ? "" : ` · ${grams} g`}</th>
          </tr></thead>
          <tbody>{TARGET_MOMENTS.map(([key, label]) => {
            const s = seen[key];
            return (
              <tr key={key} style={{ borderTop: "1px solid var(--line)" }}>
                <th scope="row" style={{ textAlign: "left", padding: "8px", fontWeight: 600 }}>{label}</th>
                <td style={{ padding: "8px" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input className="in" aria-label={`${label} from`} inputMode="numeric" placeholder="m:ss" value={text[key].low} disabled={locked}
                      onChange={(e) => edit(key, "low", e.target.value)} style={{ width: 80 }} />
                    <span aria-hidden="true">–</span>
                    <input className="in" aria-label={`${label} to`} inputMode="numeric" placeholder="m:ss" value={text[key].high} disabled={locked}
                      onChange={(e) => edit(key, "high", e.target.value)} style={{ width: 80 }} />
                  </span>
                </td>
                <td style={{ padding: "8px", fontSize: 14, whiteSpace: "nowrap" }}>
                  {s ? `${rangeText(s)} · ${s.n} ${s.n === 1 ? "roast" : "roasts"}` : <span style={{ color: "var(--muted)" }}>None yet</span>}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {maxDropC !== null && <p className="plan-note">Drop BT target is the drop limit, {maxDropC} °C.</p>}
      {warnings.map((line) => <p key={line} className="plan-callout" role="status" style={{ margin: 0 }}>{line}</p>)}
    </section>
  );
}

/** Adds to one control across a BT range of steps. */
export function AdjustRange({ rows, controls, apply }: {
  rows: readonly RunSheetRow[]; controls: readonly RoasterControl[]; apply: (rows: readonly RunSheetRow[]) => void;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [controlId, setControlId] = useState(controls[0]?.id ?? "");
  const [by, setBy] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const run = () => {
    const a = Number(from), b = Number(to), delta = Number(by.replace("−", "-"));
    const control = controls.find((c) => c.id === controlId);
    if (!control || from.trim() === "" || to.trim() === "" || !Number.isFinite(a) || !Number.isFinite(b) || a > b || by.trim() === "" || !Number.isFinite(delta) || delta === 0)
      return setMessage("Enter both BTs, lower first, and a change other than 0.");
    if (control.step > 0 && Math.abs(delta / control.step - Math.round(delta / control.step)) > 1e-9)
      return setMessage(`${control.name} moves in steps of ${control.step} ${control.unit}.`);
    const { rows: next, changed } = adjustRange(rows, a, b, control, delta);
    if (changed === 0) return setMessage(`No step from ${a} to ${b} °C sets ${control.name}.`);
    apply(next);
    setMessage(`${control.name} ${delta > 0 ? "+" : "−"}${Math.abs(delta)} on ${changed} ${changed === 1 ? "step" : "steps"} from ${a} to ${b} °C.`);
  };
  return (
    <details className="plan-more">
      <summary>Adjust a range</summary>
      <div className="plan-setup">
        <label className="plan-f"><span className="lbl">From BT · °C</span>
          <input className="in" inputMode="decimal" aria-label="From BT · °C" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="plan-f"><span className="lbl">To BT · °C</span>
          <input className="in" inputMode="decimal" aria-label="To BT · °C" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="plan-f"><span className="lbl">Control</span>
          <select className="in" aria-label="Control" value={controlId} onChange={(e) => setControlId(e.target.value)}>
            {controls.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        <label className="plan-f"><span className="lbl">Change by</span>
          <input className="in" inputMode="numeric" aria-label="Change by" placeholder="-5" value={by} onChange={(e) => setBy(e.target.value)} /></label>
      </div>
      <button type="button" className="btn2" onClick={run}>Apply to sheet</button>
      <p className="plan-note" role="status">{message ?? "Changes the numbers on the steps in that range. Blank settings stay blank. Neon marks the change from the starting sheet."}</p>
    </details>
  );
}
