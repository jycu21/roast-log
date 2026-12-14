import { formatClock, formatSheetTime, heldSettings, milestoneOf, MILESTONE_LABEL,
  type RunSheetColumn, type RowDiff, type RunSheetRow, type SheetMilestone, type SheetTime } from "./run-sheet";
import type { CSSProperties, ReactNode } from "react";
import { ClockInput } from "./clock-input";
import "./trigger-editor.css";

const labels = {
  CHARGE: "Charge", BT: "Rising BT", WINDOW: "BT range", CLOCK: "Time from charge",
  EVENT: "After an event", FC: "FC+", MANUAL: "Cue",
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

/**
 * A number field. The label's text is exactly `label` (tests and screen readers
 * find it by that); the unit suffix and the struck-out old value sit outside the label.
 */
function Amount({ label, value, change, placeholder, changed, hint, unit, lab = "te-lab", className, was, wasId }: {
  label: string; value?: number | null; change: (v: number | undefined) => void; placeholder?: string; changed?: boolean;
  hint?: string; unit?: string; lab?: string; className?: string; was?: string; wasId?: string;
}) {
  return <span className={className ? `te-f ${className}` : "te-f"}>
    <label><span className={lab}>{label}</span>
      <input className={changed ? "in chg" : "in"} type="number" step="any" inputMode="decimal" title={hint}
        aria-describedby={was === undefined ? undefined : wasId} placeholder={placeholder} value={value ?? ""}
        onChange={e => change(e.target.value === "" ? undefined : e.target.valueAsNumber)} />
    </label>
    {unit && <span className="te-unit" aria-hidden="true">{unit}</span>}
    {was !== undefined && <del id={wasId} className="te-was"><span className="te-vh">changed from </span>{was}</del>}
  </span>;
}

function CueFields({ time: t, set, probe }: { time: SheetTime; set: (t: SheetTime) => void; probe: string }) {
  return <>
    <label className="te-trig"><span className="te-lab">Trigger</span>
      <select className="in" value={t.kind} onChange={e => set(trigger(e.target.value as SheetTime["kind"], probe))}>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    {t.kind === "BT" && <Amount className="te-p" lab="te-vh" unit="°C" label="Rising BT · °C" value={t.c || undefined} change={c => set({ ...t, c: c ?? 0 })} />}
    {t.kind === "WINDOW" && <>
      <Amount className="te-p" lab="te-vh" unit="–" label="From · °C" value={t.low || undefined} change={v => set({ ...t, low: v ?? 0 })} />
      <Amount className="te-p" lab="te-vh" unit="°C" label="To · °C" value={t.high || undefined} change={v => set({ ...t, high: v ?? 0 })} />
      <label className="te-wide"><span className="te-vh">What to do</span>
        <input className="in" placeholder="What to do" value={t.action} onChange={e => set({ ...t, action: e.target.value })} /></label>
    </>}
    {(t.kind === "BT" || t.kind === "WINDOW") && t.probe !== probe &&
      <button type="button" className="btn2 te-probe" onClick={() => set({ ...t, probe })}>Use {probe} instead of {t.probe}</button>}
    {(t.kind === "CLOCK" || t.kind === "FC") && <label key={t.kind} className="te-p">
      <span className="te-vh">{t.kind === "FC" ? "Time after FC · m:ss" : "Time from charge · m:ss"}</span>
      <ClockInput required seconds={t.seconds} change={v => set({ ...t, seconds: v ?? 0 })} />
    </label>}
    {t.kind === "EVENT" && <>
      <label className="te-wide"><span className="te-vh">Event</span>
        <select className="in" value={t.event} onChange={e => set({ ...t, event: e.target.value as typeof t.event })}>
          <option value="TURN">Turning point</option><option value="DRY_END">Dry end</option><option value="FIRST_CRACK">First crack</option>
        </select></label>
      <label className="te-p"><span className="te-vh">Time after event · m:ss</span>
        <ClockInput required seconds={t.offset} change={v => set({ ...t, offset: v ?? 0 })} />
      </label>
    </>}
    {t.kind === "MANUAL" && <label className="te-wide"><span className="te-vh">Cue</span>
      <input className="in" placeholder="Cue" value={t.cue} onChange={e => set({ ...t, cue: e.target.value })} /></label>}
  </>;
}

/**
 * The typed run sheet. On a wide container every step is one aligned row under
 * a sticky column header; on a phone it is three short lines (trigger, settings,
 * details and actions). `virtualIds` are checkpoint holds projected from the
 * grid: their settings, notes and milestone can be typed, but they cannot be
 * moved, removed or retimed. `hiddenIds` are not drawn. `change` always gets the
 * full array with untouched rows passed through as the same objects.
 */
export function TriggerEditor<T extends RunSheetRow>({ rows, columns, change, make, probe, diffs, virtualIds, hiddenIds }: {
  rows: readonly T[]; columns: readonly RunSheetColumn[]; change?: (rows: T[]) => void;
  make: (t: SheetTime) => T; probe: string; diffs?: readonly RowDiff[];
  virtualIds?: ReadonlySet<string>; hiddenIds?: ReadonlySet<string>;
}) {
  const isVirtual = (row: RunSheetRow) => virtualIds?.has(row.id) ?? false;
  const isHidden = (row: RunSheetRow) => hiddenIds?.has(row.id) ?? false;
  const realCount = rows.filter(row => !isVirtual(row)).length;
  const add = (index: number) => {
    const row = make(trigger(realCount ? "BT" : "CHARGE", probe));
    change?.([...rows.slice(0, index), row, ...rows.slice(index)]);
  };
  /** The nearest real, shown step above (-1) or below (1); -1 when there is none. */
  const neighbour = (index: number, by: -1 | 1) => {
    for (let at = index + by; at >= 0 && at < rows.length; at += by) if (!isVirtual(rows[at]!) && !isHidden(rows[at]!)) return at;
    return -1;
  };
  const swap = (a: number, b: number) => {
    const next = [...rows];
    [next[a], next[b]] = [next[b]!, next[a]!];
    change?.(next);
  };

  const step = (row: T, i: number, n: number, virtual: boolean) => {
    const prior = heldSettings(rows, i);
    const diff = diffs?.find(d => d.row.id === row.id);
    const mark = milestoneOf(row);
    const patch = (fields: Partial<RunSheetRow>) => change?.(rows.map((r, at) => at === i ? { ...r, ...fields } : r));
    const when = formatSheetTime(row.time);
    const spoken = row.time.kind === "BT" ? `Rising BT ${row.time.c} °C` : when;
    const name = virtual ? `Checkpoint ${spoken}` : `Step ${n} · ${spoken}`;
    const notes = [row.stage, row.targetSeconds == null ? "" : "Target " + formatClock(row.targetSeconds),
      row.targetC == null ? "" : `Target ${row.targetC} °C`, row.watchFor].filter(Boolean).join(" · ");
    const up = neighbour(i, -1), down = neighbour(i, 1);
    const acts = !!change && !virtual;
    const cls = ["te-row", virtual && "virtual", mark && "ms", mark === "DROP" && "drop", acts && "has-act"].filter(Boolean).join(" ");
    return <section className={cls} key={row.id} role="listitem" aria-label={mark ? `${name} · ${MILESTONE_LABEL[mark]}` : name}>
      <span className="te-num" aria-hidden="true">{virtual ? "·" : n}</span>
      <div className="te-when">
        {change && !virtual ? <CueFields time={row.time} set={time => patch({ time })} probe={probe} />
          : <strong className="te-cue">{virtual && <span className="te-tag">Checkpoint</span>}{when}</strong>}
        {diff?.timeWas && <del className="te-del"><span className="te-vh">was </span>{formatSheetTime(diff.timeWas)}</del>}
      </div>
      <div className="te-set">
        {columns.map(c => {
          const value = row.settings[c.id];
          const held = prior[c.id];
          const changed = !!diff && c.id in diff.settingsWas;
          const was = changed ? String(diff.settingsWas[c.id] ?? "—") : undefined;
          if (change) return <Amount key={c.id} label={`${c.label} ${c.unit}`} value={value}
            placeholder={held == null ? "?" : String(held)} hint={held == null ? "No setting above to keep" : `Blank holds ${held}`}
            changed={changed} was={was} wasId={`${row.id}:${c.id}:was`}
            change={v => patch({ settings: { ...row.settings, [c.id]: v ?? null } })} />;
          return <span key={c.id} className="te-f te-ro-cell">
            <span className="te-lab">{c.label} {c.unit}</span>
            {value != null ? <span className={changed ? "te-v chg" : "te-v"}>{value}</span>
              : held == null ? <span className="te-v te-unk" title="No setting above to keep">?<span className="te-vh"> not known</span></span>
              : <span className="te-v te-hold" title={`Holds ${held}`}><span className="te-vh">hold </span>{held}</span>}
          </span>;
        })}
        {change
          ? <label className="te-ms"><span className="te-lab">Milestone</span>
            <select className="in" value={mark ?? ""} onChange={e => patch({ milestone: (e.target.value || null) as SheetMilestone | null })}>
              <option value="">None</option>
              {Object.entries(MILESTONE_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
          : <span className="te-ms">{mark && <span className="ms-pill on">◆ {MILESTONE_LABEL[mark]}</span>}</span>}
      </div>
      {acts && <div className="te-act">
        <button type="button" aria-label={`Move step ${n} up`} disabled={up < 0} onClick={() => swap(i, up)}>↑</button>
        <button type="button" aria-label={`Move step ${n} down`} disabled={down < 0} onClick={() => swap(i, down)}>↓</button>
        <button type="button" aria-label={`Insert after step ${n}`} onClick={() => add(i + 1)}>+</button>
        <button type="button" aria-label={`Remove step ${n}`} onClick={() => change?.(rows.filter(r => r !== row))}>×</button>
      </div>}
      {change ? <details className="te-more">
        <summary>Stage, targets and notes{notes && <span className="te-prev"> · {notes}</span>}</summary>
        <div className="te-more-grid">
          <label className="te-dl">Stage<input className="in" value={row.stage} onChange={e => patch({ stage: e.target.value })} /></label>
          <label className="te-dl">Target time · m:ss
            <ClockInput seconds={row.targetSeconds} change={v => patch({ targetSeconds: v ?? undefined })} /></label>
          <label className="te-dl">Target BT · °C<input className="in" type="number" step="any" inputMode="decimal" value={row.targetC ?? ""}
            onChange={e => patch({ targetC: e.target.value === "" ? undefined : e.target.valueAsNumber })} /></label>
          <label className="te-dl">Watch for<input className="in" value={row.watchFor} onChange={e => patch({ watchFor: e.target.value })} /></label>
        </div>
      </details> : notes && <small className="te-more">{notes}</small>}
    </section>;
  };

  const items: ReactNode[] = [];
  let number = 0;
  let hiddenRun = 0;
  const gap = (key: string) => {
    if (hiddenRun > 0) items.push(<div key={`gap:${key}`} className="te-gap" aria-hidden="true">⋯ {hiddenRun} hidden</div>);
    hiddenRun = 0;
  };
  rows.forEach((row, i) => {
    const virtual = isVirtual(row);
    // Real steps keep their validator numbers even when hidden; checkpoints are not numbered.
    if (!virtual) number += 1;
    if (isHidden(row)) { hiddenRun += 1; return; }
    gap(row.id);
    items.push(step(row, i, number, virtual));
  });
  gap("end");

  return <div className={change ? "te" : "te ro"} role="list" aria-label="Run sheet" style={{ "--n": columns.length } as CSSProperties}>
    <p className="te-help">
      {change && "Steps run in the order shown. A blank setting keeps the one above. Mark the last step as Drop. "}
      <span className="te-key"><i className="te-held-key">Grey italic</i> held from above · <b>?</b> no setting above to keep</span>
    </p>
    <div className="te-cols" aria-hidden="true">
      <span>#</span><span>Trigger</span>
      {columns.map(c => <span key={c.id} title={`${c.label} ${c.unit}`} className="te-col-n">{c.label} <small>{c.unit}</small></span>)}
      <span>Milestone</span>{change && <span />}
    </div>
    {items}
    {change && <button type="button" className="btn2 te-add" onClick={() => add(rows.length)}>Add step</button>}
  </div>;
}
