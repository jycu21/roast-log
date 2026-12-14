import type { ExecutionMode, ExecutionReview, Observation, Roaster, RunSheetRow } from "../../../shared/api/contracts";
import { observationBT } from "../../../entities/run-sheet/trial";

const choices: Record<ExecutionMode, string> = {
  FOLLOWED: "Followed the plan",
  CHANGED: "Followed with changes",
  PARTIAL: "Some settings known",
  UNKNOWN: "Unknown",
};

export function ScheduleReview({ mode, choose, revision, conflict }: {
  mode: ExecutionMode;
  choose: (mode: ExecutionMode) => void;
  revision: number | null;
  conflict: boolean;
}) {
  return <section className="card" aria-label="Execution review">
    <strong>{revision === null ? "Settings used" : `Plan v${revision} · Settings used`}</strong>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBlock: 10 }}>
      {(Object.keys(choices) as ExecutionMode[]).map(key =>
        revision === null && (key === "FOLLOWED" || key === "CHANGED") ? null :
          <button type="button" key={key} aria-pressed={mode === key} className={mode === key ? "btn" : "btn2"}
            style={{ minHeight: 44 }} disabled={key === "FOLLOWED" && conflict}
            onClick={() => choose(key)}>{choices[key]}</button>)}
    </div>
    <small>{conflict && revision !== null ? "Recorded changes retained. Choose Followed with changes to confirm the remaining instructions." :
      "Confirming instructions leaves measured temperatures and times separate."}</small>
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
        <summary>{shortcut ? `${obs.btC} °C rising · ${obs.seconds ?? "—"} s · ${obs.state === "CONFIRMED" ? "Confirmed" : "Estimated"} · Edit source or reading` : `Observation ${index + 1}`}</summary>
        <fieldset style={{ display: "flex", flexWrap: "wrap", gap: 12, minWidth: 0 }}>
          <legend>Observation {index + 1}</legend>
          {steps.length > 0 && <label>Step
            <select className="in" value={obs.stepId ?? ""} onChange={e => replace(index, { stepId: e.target.value || null })}>
              <option value="">Independent</option>
              {steps.map((row, i) => <option key={row.id} value={row.id}>{i + 1} · {row.stage}</option>)}
            </select>
          </label>}
          <label>Control
            <select className="in" value={obs.controlId ?? ""} onChange={e => replace(index, { controlId: e.target.value || null })}>
              <option value="">Unknown</option>
              {controls.map(c => <option key={c.id} value={c.id}>{c.name} {c.unit}</option>)}
            </select>
          </label>
          {(["value", "btC", "seconds"] as const).map((key, i) =>
            <label key={key} style={{ width: 110 }}>{["Setting", "BT · °C", "Elapsed · s"][i]}
              <input className="in" type="number" step={key === "seconds" ? 1 : "any"} value={obs[key] ?? ""}
                onChange={e => replace(index, { [key]: e.target.value === "" ? null : e.target.valueAsNumber })} />
            </label>)}
          <label>BT direction
            <select className="in" value={obs.crossing ?? ""} onChange={e => replace(index, { crossing: (e.target.value || undefined) as Observation["crossing"] })}>
              <option value="">Unknown</option><option value="RISING">Rising after turn</option><option value="FALLING">Falling before turn</option>
            </select>
          </label>
          <label>Source
            <input className="in" value={obs.source ?? ""} onChange={e => replace(index, { source: e.target.value })} />
          </label>
          <label><input type="checkbox" checked={obs.state === "ESTIMATED"}
            onChange={e => replace(index, { state: e.target.checked ? "ESTIMATED" : "CONFIRMED" })} /> Estimated</label>
          <button type="button" className="btn2" onClick={() => change({ ...review, observations: observations.filter((_, i) => i !== index) })}>Remove observation</button>
        </fieldset>
      </details>;
    })}
    <button type="button" className="btn2" onClick={() => change({ ...review, observations: [...observations,
      { stepId: null, controlId: null, value: null, btC: null, seconds: null, state: "CONFIRMED" }] })}>Add observation</button>
  </>;
}
