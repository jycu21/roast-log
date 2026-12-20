import type { ExecutionMode, ExecutionReview, Observation, Roaster, RunSheetRow } from "../../../shared/api/contracts";
import { ClockInput } from "../../../entities/run-sheet/clock-input";
import { formatClock } from "../../../entities/run-sheet/run-sheet";
import { observationBT } from "../../../entities/run-sheet/trial";

const choices: Record<ExecutionMode, string> = {
  FOLLOWED: "Followed the plan",
  CHANGED: "Changed some steps",
  PARTIAL: "Only know some settings",
  UNKNOWN: "Not recorded",
};

export function ScheduleReview({ mode, choose, revision, name = null, conflict, plain = false }: {
  mode: ExecutionMode;
  /** The saved profile the roast was recorded from, such as V4.3. */
  name?: string | null;
  choose: (mode: ExecutionMode) => void;
  revision: number | null;
  conflict: boolean;
  /** Inside another card: no card of its own. */
  plain?: boolean;
}) {
  return <section className={plain ? undefined : "card"} aria-label="Did you follow the plan">
    <strong>{revision === null ? "Settings you used" : `Did you follow ${name ?? `plan v${revision}`}?`}</strong>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBlock: 10 }}>
      {(Object.keys(choices) as ExecutionMode[]).map(key =>
        revision === null && (key === "FOLLOWED" || key === "CHANGED") ? null :
          <button type="button" key={key} aria-pressed={mode === key} className={mode === key ? "btn" : "btn2"}
            style={{ minHeight: 44 }} disabled={key === "FOLLOWED" && conflict}
            onClick={() => choose(key)}>{choices[key]}</button>)}
    </div>
    <small>{conflict && revision !== null ? "You changed some steps below, so pick Changed some steps." :
      "Machine settings only. Times and temperatures go in Roast milestones."}</small>
  </section>;
}

export function Observations({ review, change, controls, steps }: {
  review: ExecutionReview;
  change: (review: ExecutionReview) => void;
  controls: Roaster["controls"];
  steps: RunSheetRow[];
}) {
  const { observations } = review;
  const replace = (index: number, patch: Partial<Observation>) =>
    change({ ...review, observations: observations.map((obs, i) => {
      if (i !== index) return obs;
      const recheck = (obs.crossing === "RISING" || patch.crossing === "RISING") &&
        ("seconds" in patch || "btC" in patch || "crossing" in patch || "value" in patch);
      return recheck ? { ...obs, ...patch, source: undefined, state: "ESTIMATED" } : { ...obs, ...patch };
    }) });
  return <>
    {observations.map((obs, index) => {
      const shortcut = obs.crossing === "RISING" && obs.btC != null && observationBT.includes(obs.btC) &&
        obs.controlId == null && obs.stepId == null && obs.value == null;
      return <details key={index} open={!shortcut}>
        <summary>{shortcut ? `${obs.btC} °C at ${obs.seconds == null ? "—" : formatClock(obs.seconds)} · ${obs.state === "CONFIRMED" ? "Exact" : "Rough"} · Edit` : `Reading ${index + 1}`}</summary>
        <fieldset className="extra-reading">
          <legend>Reading {index + 1}</legend>
          {steps.length > 0 && <label>Plan step
            <select className="in" value={obs.stepId ?? ""} onChange={e => replace(index, { stepId: e.target.value || null })}>
              <option value="">Not tied to a step</option>
              {steps.map((row, i) => <option key={row.id} value={row.id}>{i + 1} · {row.stage}</option>)}
            </select>
          </label>}
          <label>Control
            <select className="in" value={obs.controlId ?? ""} onChange={e => replace(index, { controlId: e.target.value || null })}>
              <option value="">Not sure</option>
              {controls.map(c => <option key={c.id} value={c.id}>{c.name} {c.unit}</option>)}
            </select>
          </label>
          {(["value", "btC"] as const).map((key, i) =>
            <label key={key} style={{ width: 110 }}>{["Set to", "BT · °C"][i]}
              <input className="in" type="number" step="any" value={obs[key] ?? ""}
                onChange={e => replace(index, { [key]: e.target.value === "" ? null : e.target.valueAsNumber })} />
            </label>)}
          <label>Time from charge · m:ss
            <ClockInput seconds={obs.seconds} change={seconds => replace(index, { seconds })} />
          </label>
          <label>BT was
            <select className="in" value={obs.crossing ?? ""} onChange={e => replace(index, { crossing: (e.target.value || undefined) as Observation["crossing"] })}>
              <option value="">Not sure</option><option value="RISING">Going up, after turning point</option><option value="FALLING">Going down, before turning point</option>
            </select>
          </label>
          <label>Where you read it
            <input className="in" placeholder="e.g. photo 2" value={obs.source ?? ""} onChange={e => replace(index, { source: e.target.value })} />
          </label>
          <label><input type="checkbox" checked={obs.state === "ESTIMATED"}
            onChange={e => replace(index, { state: e.target.checked ? "ESTIMATED" : "CONFIRMED" })} /> Rough guess</label>
          <button type="button" className="btn2" onClick={() => change({ ...review, observations: observations.filter((_, i) => i !== index) })}>Remove reading</button>
        </fieldset>
      </details>;
    })}
    <button type="button" className="btn2" onClick={() => change({ ...review, observations: [...observations,
      { stepId: null, controlId: null, value: null, btC: null, seconds: null, state: "CONFIRMED" }] })}>Add reading</button>
  </>;
}
