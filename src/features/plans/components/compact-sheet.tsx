import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import type { Plan, Roaster } from "../../../shared/api/contracts";
import { validateManualSheet } from "../../../entities/run-sheet/manual-sheet";
import { MILESTONE_LABEL, formatClock, formatSheetTime, heldSetting, milestoneOf } from "../../../entities/run-sheet/run-sheet";
import { PATTERN_LABEL, preCrackSteps, projectCheckpoints } from "../../../entities/run-sheet/checkpoint-grid";
import "./compact-sheet.css";

export function CompactSheet({ plan, lot, roaster, close }: {
  plan: Plan; lot: string; roaster: Roaster; close: () => void;
}) {
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const wasInert = root.inert;
    root.inert = true;
    return () => { root.inert = wasInert; };
  }, []);
  const [changesOnly, setChangesOnly] = useState(true);
  const viewName = useId();
  const sheet = plan.sheet;
  const machine = sheet?.machine ?? roaster;
  const limit = sheet?.maxDropC;
  const result = validateManualSheet(machine, plan.rows, plan.chargeC, limit ?? null);
  const issues = [...result.errors, ...result.review];
  if (!sheet) issues.push("Legacy plan without a controller snapshot.");
  if (sheet && sheet.configRevision !== roaster.configRevision) issues.push("Controller settings changed since this revision.");
  if (sheet?.slotId && !roaster.sizes.some(size => size.slotId === sheet.slotId)) issues.push("The recorded slot has been removed.");
  const drum = machine.controls.find(c => c.id === roaster.id + ":drum" && c.name === "Drum");
  const controls = machine.controls.filter(c => c !== drum);
  const header = (id: string, name: string) => id === roaster.id + ":heat" && name === "Heat"
    ? "Fire" : id === roaster.id + ":air" && name === "Air" ? "Fan" : name;
  const initial = drum && plan.rows[0]?.settings[drum.id];
  const constant = drum && initial != null && plan.rows.every((_, i) => heldSetting(plan.rows, i, drum.id) === initial);

  // Held settings always come from the full projection; the filter only chooses which of its rows print.
  const grid = sheet?.checkpoints;
  const projection = grid ? projectCheckpoints(plan.rows, grid, machine.btProbe ?? "BT", limit ?? null) : null;
  const all = projection?.rows ?? plan.rows;
  // Only simplify the read-only copy. Retain events, cues, explicit
  // limits and targets, including a repeat that could reset after FC.
  const preFC = preCrackSteps(all);
  const hidden = new Set<string>();
  all.forEach((row, i) => {
    if (!changesOnly || i === 0 || row.time.kind !== "BT" || milestoneOf(row) ||
        row.stage || row.watchFor || row.targetC != null || row.targetSeconds != null) return;
    if (Object.entries(row.settings).every(([id, value]) =>
      value == null || ((!preFC.size || preFC.has(row.id)) && heldSetting(all, i - 1, id) === value))) hidden.add(row.id);
  });
  const canFilter = !!grid || all.some(r => r.time.kind === "BT");
  const shown = all.flatMap((row, i) => (hidden.has(row.id) ? [] : [i]));
  const span = controls.length + 2;

  const body = shown.map((i, k) => {
    const row = all[i]!;
    const mark = milestoneOf(row);
    const virtual = projection?.virtualIds.has(row.id) ?? false;
    const before = k === 0 ? -1 : shown[k - 1]!;
    const drumStep = drum && !constant && (before < 0 || heldSetting(all, before, drum.id) !== heldSetting(all, i, drum.id));
    return (
      <tr key={row.id} className={[mark === "DROP" && "drop-step", virtual && "cp-row"].filter(Boolean).join(" ") || undefined}>
        <td>{mark === "DROP" && <strong>Drop · </strong>}{virtual && <span className="vh">Checkpoint </span>}{formatSheetTime(row.time)}
          {preFC.has(row.id) && <small className="before-fc">Before FC only</small>}
          {drumStep && <small>{drum.name} {heldSetting(all, i, drum.id) ?? "?"} {drum.unit}</small>}</td>
        {controls.map(c => {
          const own = row.settings[c.id];
          const held = heldSetting(all, i, c.id);
          if (own != null) return <td key={c.id}>{own}</td>;
          if (held === null) return <td key={c.id}>?</td>;
          return virtual ? <td key={c.id} className="held"><span className="vh">hold </span>{held}</td> : <td key={c.id}>Hold</td>;
        })}
        <td>{[mark && mark !== "DROP" && formatSheetTime(row.time) !== MILESTONE_LABEL[mark]
          && row.stage !== MILESTONE_LABEL[mark] ? MILESTONE_LABEL[mark] : null, row.stage, row.targetSeconds == null ? null : formatClock(row.targetSeconds),
          row.targetC == null ? null : `${row.targetC} °C`, row.watchFor].filter(Boolean).join(" · ") || (virtual ? "Hold" : "—")}</td>
      </tr>);
  });

  return createPortal(
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label="Saved run sheet" onKeyDown={e => { if (e.key === "Escape") close(); }}>
      <article className="paper-sheet">
        <nav><button className="btn2" autoFocus onClick={close}>Back to plan</button>
          <button className="btn" onClick={() => window.print()}>Print sheet</button></nav>
        <div className="sheet-kicker">Roast Log · {machine.name} · Revision {plan.revision ?? 0}</div>
        <h1>{lot}</h1>
        <p>{sheet?.objective?.label ?? "Unspecified objective"} · {sheet?.experimental ? "Experimental · " : ""}
          {issues.length ? "Needs review" : "Executable"}</p>
        {issues.length > 0 && <aside>{issues.join(" ")}</aside>}
        <p className="sheet-setup"><strong>Charge {plan.chargeC == null ? "unknown" : plan.chargeC + " °C"}</strong>
          {limit != null && <> · <strong>Limit {limit} °C</strong></>}
          <br />{sheet?.nominalGrams == null ? "Unassigned" : `${sheet.nominalGrams} g slot`} · {plan.grams} g planned
          · Probe {machine.btProbe ?? "unverified"}
          {constant && <span> · {drum.name} {initial}{drum.unit === "level" ? "" : " " + drum.unit}</span>}
          {grid && <><br />Grid {grid.startC}–{grid.endC} °C · {PATTERN_LABEL[grid.pattern]}</>}</p>
        {canFilter && <div className="sheet-filter">
          <div role="radiogroup" aria-label="Show steps">
            <label><input type="radio" name={viewName} checked={!changesOnly} onChange={() => setChangesOnly(false)} /> All checkpoints</label>
            <label><input type="radio" name={viewName} checked={changesOnly} onChange={() => setChangesOnly(true)} /> Changes only</label>
          </div>
        </div>}
        {canFilter && <p className="sheet-shown" aria-live="polite">
          {changesOnly ? `Changes only · ${all.length - shown.length} hold rows hidden` : "All checkpoints shown"}</p>}
        {projection && projection.notices.length > 0 && <ul className="sheet-notices">
          {projection.notices.map((line, i) => <li key={i}>{line}</li>)}</ul>}
        <table>
          <thead>
            {limit != null && <tr><th className="hard-limit" colSpan={span}>Drop by {limit} °C even if the target time comes later.</th></tr>}
            {preFC.size > 0 && <tr><th className="fc-rule" colSpan={span}><strong>Early first crack</strong> · Skip remaining pre-FC steps. Follow the FC cue. “Hold” keeps the last setting actually used.</th></tr>}
            <tr><th>Trigger</th>{controls.map(c => <th key={c.id}>{header(c.id, c.name)}<small>{c.unit}</small></th>)}<th>Target</th></tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
        <p className="sheet-key">↑ Rising BT · Hold keeps the preceding setting · ? Unknown
          {projection && <> · <i>Italic</i> checkpoint showing the setting it holds</>}<br />
          Follow the printed order. If a cue has passed or an event arrives early, review the remaining steps manually. Hard limits always take priority.</p>
        {sheet?.notes && <section><h2>Sheet notes</h2><div className="sheet-notes">{sheet.notes}</div></section>}
      </article>
    </div>, document.body,
  );
}
