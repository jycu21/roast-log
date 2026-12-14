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
      <summary>Rising BT observations · optional</summary>
      <p>Enter elapsed seconds from charge, on the way up after turning. Leave unreadable times blank. Use Add observation below for other temperatures or falling readings.</p>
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
            <input className="in" type="number" min={1} step={1} inputMode="numeric" aria-label={c + " °C rising seconds"}
              placeholder="s" value={obs?.seconds ?? ""} onChange={e =>
                update({ state: "ESTIMATED", source: undefined, seconds: e.target.value ? e.target.valueAsNumber : null })} />
          </label>
          <span>{obs?.seconds == null ? "—" : formatClock(obs.seconds)}</span>
          <select className="in" aria-label={c + " °C reliability"} disabled={obs?.seconds == null} value={obs?.seconds == null ? "" : obs.state}
            onChange={e => update({ state: e.target.value as Observation["state"] })}>
            <option disabled value="">Unknown</option><option value="ESTIMATED">Estimated</option><option value="CONFIRMED">Confirmed</option>
          </select>
        </div>;
      })}
      {trace.conflicts.size > 0 && <p role="alert">Check the sequence at {[...trace.conflicts].join(", ")} °C. Conflicting times are excluded.</p>}
      <p>Only confirmed times count towards the averages between temperatures. Change where a reading came from under Observations.</p>
    </details>
    <details>
      <summary>Session context · optional</summary>
      <p>Use the same unique session name for consecutive batches. Leave gaps unknown unless timed.</p>
      <div className="trial-session">
        <label>Session ID<input className="in" maxLength={120} value={session?.id ?? ""} placeholder="Date and session name"
          onChange={e => amend({ id: e.target.value || undefined })} /></label>
        <label>Batch position<input className="in" type="number" min={1} step={1} value={session?.position ?? ""}
          onChange={e => amend({ position: e.target.value ? e.target.valueAsNumber : undefined })} /></label>
        <label>Previous roast or profile<input className="in" maxLength={120} value={session?.previous ?? ""}
          onChange={e => amend({ previous: e.target.value || undefined })} /></label>
        <label>Previous drop · °C<input className="in" type="number" step="any" value={session?.previousDropC ?? ""}
          onChange={e => amend({ previousDropC: e.target.value ? e.target.valueAsNumber : undefined })} /></label>
        <label>Previous drop to charge · s<input className="in" type="number" min={0} step={1} value={session?.gapSeconds ?? ""}
          onChange={e => amend({ gapSeconds: e.target.value ? e.target.valueAsNumber : undefined })} /></label>
        <label>Preheat or heat soak<input className="in" maxLength={500} value={session?.soak ?? ""}
          onChange={e => amend({ soak: e.target.value || undefined })} /></label>
      </div>
    </details>
  </div>;
}
