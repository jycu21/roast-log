import type { ExecutionReview, Observation } from "../../../shared/api/contracts";
import { observationBT, progression } from "../../../entities/run-sheet/trial";
import { formatClock } from "../../../entities/run-sheet/run-sheet";
import "./trial-fields.css";

type Props = { review: ExecutionReview; change: (value: ExecutionReview) => void };

// The six shortcuts edit independent rising observations in place.
// Other directions, observed controls, duplicate readings and custom BTs
// remain individually editable in the full observations list.
export function TrialFields({ review, change, turn, drop }: Props & { turn: number | null; drop: number | null }) {
  const { observations, session } = review;
  const trace = progression(observations, turn, drop);
  const amend = (patch: NonNullable<ExecutionReview["session"]>) =>
    change({ ...review, session: { ...session, ...patch } });
  return <div className="trial-fields">
    <details>
      <summary>Time at each BT · optional</summary>
      <p>Type the time from charge when BT passed each temperature on the way up. Leave blank if you can't read it. Used to work out rate of rise between temperatures.</p>
      {observationBT.map(c => {
        const index = observations.findIndex(o => o.crossing === "RISING" && o.btC === c &&
          o.controlId == null && o.stepId == null && o.value == null);
        const obs = observations[index];
        const update = (patch: Partial<Observation>) => {
          const row: Observation = { state: "ESTIMATED", crossing: "RISING", btC: c,
            value: null, controlId: null, stepId: null, seconds: null, ...obs, ...patch };
          const next = [...observations];
          if (index === -1) next.push(row);
          else if (row.seconds == null) next.splice(index, 1);
          else next[index] = row;
          change({ ...review, observations: next });
        };
        return <div key={c} className="trial-time">
          <label>{c} °C
            <input className="in" type="number" min={1} step={1} inputMode="numeric" aria-label={"Time at " + c + " °C"}
              placeholder="s" value={obs?.seconds ?? ""} onChange={e =>
                update({ state: "ESTIMATED", source: undefined, seconds: e.target.value ? e.target.valueAsNumber : null })} />
          </label>
          <span>{obs?.seconds == null ? "—" : formatClock(obs.seconds)}</span>
          <select className="in" aria-label={"How sure of time at " + c + " °C"} disabled={obs?.seconds == null} value={obs?.seconds == null ? "" : obs.state}
            onChange={e => update({ state: e.target.value as Observation["state"] })}>
            <option disabled value="">Not checked</option><option value="ESTIMATED">Rough</option><option value="CONFIRMED">Exact</option>
          </select>
        </div>;
      })}
      {trace.conflicts.size > 0 && <p role="alert">Times at {[...trace.conflicts].join(", ")} °C are out of order. They are left out until fixed.</p>}
      <p>Only Exact times count towards rate of rise.</p>
    </details>
    <details>
      <summary>Session · optional</summary>
      <p>For batches roasted back to back. The first batch of the day runs differently from the next, so this lets the app compare like with like. Use the same session name for every batch that day.</p>
      <div className="trial-session">
        <label>Session name<input className="in" maxLength={120} value={session?.id ?? ""} placeholder="e.g. 14 Dec morning"
          onChange={e => amend({ id: e.target.value || undefined })} /></label>
        <label>Batch no. in session<input className="in" type="number" min={1} step={1} value={session?.position ?? ""}
          onChange={e => amend({ position: e.target.value ? e.target.valueAsNumber : undefined })} /></label>
        <label>Roast before this one<input className="in" maxLength={120} value={session?.previous ?? ""}
          onChange={e => amend({ previous: e.target.value || undefined })} /></label>
        <label>Last batch's drop BT · °C<input className="in" type="number" step="any" value={session?.previousDropC ?? ""}
          onChange={e => amend({ previousDropC: e.target.value ? e.target.valueAsNumber : undefined })} /></label>
        <label>Time from last drop to this charge · s<input className="in" type="number" min={0} step={1} value={session?.gapSeconds ?? ""}
          onChange={e => amend({ gapSeconds: e.target.value ? e.target.valueAsNumber : undefined })} /></label>
        <label>Warm-up before this batch<input placeholder="e.g. 20 min at 250 °C" className="in" maxLength={500} value={session?.soak ?? ""}
          onChange={e => amend({ soak: e.target.value || undefined })} /></label>
      </div>
    </details>
  </div>;
}
