import { formatClock, formatSheetTime, heldSettings, milestoneOf, moveRow, MILESTONE_LABEL,
  type RunSheetColumn, type RowDiff, type RunSheetRow, type SheetMilestone, type SheetTime } from "./run-sheet";

const labels = {
  CHARGE: "Charge", BT: "Rising BT", WINDOW: "BT window", CLOCK: "Elapsed",
  EVENT: "Event", FC: "FC+", MANUAL: "Manual cue",
};
function trigger(kind: SheetTime["kind"], probe: string): SheetTime {
  switch (kind) {
    case "CHARGE": return { kind };
    case "CLOCK": case "FC": return { kind, seconds: 0 };
    case "BT": return { kind, probe, c: 0 };
    case "WINDOW": return { kind, probe, low: 0, high: 0, action: "" };
    case "EVENT": return { kind, event: "FIRST_CRACK", offset: 0 };
    case "MANUAL": return { kind, cue: "" };
  }
}

function Amount({ label, value, change, placeholder, changed }: {
  label: string; value?: number | null; change: (v: number | undefined) => void; placeholder?: string; changed?: boolean;
}) {
  return <label>{label}<input className={changed ? "in chg" : "in"} type="number" step="any" inputMode="decimal"
    placeholder={placeholder} value={value ?? ""} onChange={e => change(e.target.value === "" ? undefined : e.target.valueAsNumber)} /></label>;
}

function CueFields({ time: t, set, probe }: { time: SheetTime; set: (t: SheetTime) => void; probe: string }) {
  return <>
    <label>Trigger<select className="in" value={t.kind} onChange={e => set(trigger(e.target.value as SheetTime["kind"], probe))}>
      {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    {t.kind === "BT" && <Amount label="Rising BT · °C" value={t.c || undefined} change={c => set({ ...t, c: c ?? 0 })} />}
    {t.kind === "WINDOW" && <>
      <Amount label="From · °C" value={t.low || undefined} change={v => set({ ...t, low: v ?? 0 })} />
      <Amount label="To · °C" value={t.high || undefined} change={v => set({ ...t, high: v ?? 0 })} />
      <label>Window action<input className="in" value={t.action} onChange={e => set({ ...t, action: e.target.value })} /></label>
    </>}
    {(t.kind === "BT" || t.kind === "WINDOW") && t.probe !== probe &&
      <button type="button" className="btn2" onClick={() => set({ ...t, probe })}>Use {probe} instead of {t.probe}</button>}
    {(t.kind === "CLOCK" || t.kind === "FC") && <Amount label={t.kind === "FC" ? "After FC · s" : "Elapsed · s"}
      value={t.seconds} change={v => set({ ...t, seconds: v ?? 0 })} />}
    {t.kind === "EVENT" && <>
      <label>Event<select className="in" value={t.event} onChange={e => set({ ...t, event: e.target.value as typeof t.event })}>
        <option value="TURN">Turning point</option><option value="DRY_END">Dry end</option><option value="FIRST_CRACK">First crack</option>
      </select></label>
      <Amount label="After event · s" value={t.offset} change={v => set({ ...t, offset: v ?? 0 })} />
    </>}
    {t.kind === "MANUAL" && <label>Cue<input className="in" value={t.cue} onChange={e => set({ ...t, cue: e.target.value })} /></label>}
  </>;
}

export function TriggerEditor<T extends RunSheetRow>({ rows, columns, change, make, probe, diffs }: {
  rows: readonly T[]; columns: readonly RunSheetColumn[]; change?: (rows: T[]) => void;
  make: (t: SheetTime) => T; probe: string; diffs?: readonly RowDiff[];
}) {
  const add = (index: number) => {
    const row = make(trigger(rows.length ? "BT" : "CHARGE", probe));
    change?.([...rows.slice(0, index), row, ...rows.slice(index)]);
  };
  return <div className="cue-editor" role="list" aria-label="Run sheet">
    {change && <small>Steps run in the order shown. Blank settings hold the last value. Mark the final instruction as Drop.</small>}
    {rows.map((row, i) => {
      const prior = heldSettings(rows, i);
      const diff = diffs?.find(d => d.row.id === row.id);
      const mark = milestoneOf(row);
      const patch = (fields: Partial<RunSheetRow>) => change?.(rows.map((r, at) => at === i ? { ...r, ...fields } : r));
      return <section className="cue-row" key={row.id} role="listitem">
        <div className="cue-head">
          <strong>{i + 1} · {formatSheetTime(row.time)}{mark ? ` · ${MILESTONE_LABEL[mark]}` : ""}</strong>
          {diff?.timeWas && <del>{formatSheetTime(diff.timeWas)}</del>}
          {change && <div>
            <button type="button" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => change([...moveRow(rows, i, -1)])}>↑</button>
            <button type="button" aria-label={`Move step ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => change([...moveRow(rows, i, 1)])}>↓</button>
            <button type="button" aria-label={`Insert after step ${i + 1}`} onClick={() => add(i + 1)}>+</button>
            <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => change(rows.filter(r => r !== row))}>×</button>
          </div>}
        </div>
        {change ? <>
          <div className="cue-grid">
            <CueFields time={row.time} set={time => patch({ time })} probe={probe} />
            <label>Milestone<select className="in" value={mark ?? ""} onChange={e => patch({ milestone: (e.target.value || null) as SheetMilestone | null })}>
              <option value="">None</option>
              {Object.entries(MILESTONE_LABEL).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></label>
          </div>
          <div className="cue-grid">{columns.map(c =>
            <Amount key={c.id} label={`${c.label} ${c.unit}`} value={row.settings[c.id]}
              placeholder={prior[c.id] == null ? "Unknown" : `Hold ${prior[c.id]}`} changed={!!diff && c.id in diff.settingsWas}
              change={v => patch({ settings: { ...row.settings, [c.id]: v ?? null } })} />)}
          </div>
          <details><summary>Stage, targets and cues</summary>
            <div className="cue-grid">
              <label>Stage<input className="in" value={row.stage} onChange={e => patch({ stage: e.target.value })} /></label>
              <Amount label="Target time · s" value={row.targetSeconds} change={v => patch({ targetSeconds: v })} />
              <Amount label="Target BT · °C" value={row.targetC} change={v => patch({ targetC: v })} />
              <label>Watch for<input className="in" value={row.watchFor} onChange={e => patch({ watchFor: e.target.value })} /></label>
            </div>
          </details>
        </> : <>
          <div>{columns.map(c => `${c.label} ${row.settings[c.id] ?? (prior[c.id] == null ? "?" : "hold " + prior[c.id])} ${c.unit}`).join(" · ")}</div>
          <small>{[row.stage, row.targetSeconds == null ? "" : "Target " + formatClock(row.targetSeconds),
            row.targetC == null ? "" : `Target ${row.targetC} °C`, row.watchFor].filter(Boolean).join(" · ")}</small>
        </>}
      </section>;
    })}
    {change && <button type="button" className="btn2" onClick={() => add(rows.length)}>Add step</button>}
  </div>;
}
