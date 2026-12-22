import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import type { Plan, Roaster } from "../../../shared/api/contracts";
import { validateManualSheet } from "../../../entities/run-sheet/manual-sheet";
import { MILESTONE_LABEL, formatClock, formatSheetTime, heldSetting, milestoneOf } from "../../../entities/run-sheet/run-sheet";
import { PATTERN_LABEL, preCrackSteps, projectCheckpoints } from "../../../entities/run-sheet/checkpoint-grid";
import { panelName } from "../../../entities/run-sheet/setting-bands";
import "./compact-sheet.css";

const STATUS: Record<string, string> = { Executable: "Ready to roast", "Needs review": "Check before roasting", Invalid: "Fix before roasting" };

/**
 * The run sheet to roast from, read only. Actions only shows the steps that
 * change something, plus events, targets, notes and drop. `unsaved` is for a
 * plan still being edited, and `checks` are what the editor still wants checked.
 */
export function CompactSheet({ plan, lot, roaster, close, unsaved = false, checks = [] }: {
  plan: Plan; lot: string; roaster: Roaster; close: () => void; unsaved?: boolean; checks?: readonly string[];
}) {
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const wasInert = root.inert;
    root.inert = true;
    return () => { root.inert = wasInert; };
  }, []);
  const [actionsOnly, setActionsOnly] = useState(true);
  const viewName = useId();
  const sheet = plan.sheet;
  const machine = sheet?.machine ?? roaster;
  const limit = sheet?.maxDropC;
  const result = validateManualSheet(machine, plan.rows, plan.chargeC, limit ?? null);
  const issues = [...result.errors, ...result.review, ...checks];
  if (!sheet) issues.push("Plan was made before the roaster's controls were saved.");
  if (sheet && !unsaved && sheet.configRevision !== roaster.configRevision) issues.push("The roaster's controls changed after this plan was saved.");
  if (sheet?.slotId && !roaster.sizes.some(size => size.slotId === sheet.slotId)) issues.push(`The ${sheet.nominalGrams == null ? "" : sheet.nominalGrams + " g "}batch size was removed.`);
  const slotGrams = sheet?.nominalGrams ?? roaster.sizes.find(size => size.slotId === sheet?.slotId)?.grams ?? null;
  const drum = machine.controls.find(c => c.id === roaster.id + ":drum" && c.name === "Drum");
  const controls = machine.controls.filter(c => c !== drum);
  const initial = drum && plan.rows[0]?.settings[drum.id];
  const constant = drum && initial != null && plan.rows.every((_, i) => heldSetting(plan.rows, i, drum.id) === initial);

  // Held settings always come from the full grid. The filter only chooses which of its rows print.
  const grid = sheet?.checkpoints;
  const projection = grid ? projectCheckpoints(plan.rows, grid, machine.btProbe ?? "BT", limit ?? null) : null;
  const all = projection?.rows ?? plan.rows;
  // Only the read-only copy is simplified. Events, cues, limits and targets
  // stay, and so does a repeat that could reset a setting after FC.
  const preFC = preCrackSteps(all, plan.milestones?.firstCrackC ?? null);
  const hidden = new Set<string>();
  all.forEach((row, i) => {
    if (!actionsOnly || i === 0 || row.time.kind !== "BT" || milestoneOf(row) ||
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
        <td>{mark === "DROP" && <strong>Drop · </strong>}{virtual && <span className="vh">Guide </span>}{formatSheetTime(row.time)}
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
          row.targetC == null ? null : `${row.targetC} °C`, row.watchFor].filter(Boolean).join(" · ") || (virtual ? "Hold" : "")}</td>
      </tr>);
  });

  return createPortal(
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label="Saved run sheet" onKeyDown={e => { if (e.key === "Escape") close(); }}>
      <article className="paper-sheet">
        <nav><button className="btn2" autoFocus onClick={close}>Back to plan</button>
          <button className="btn" onClick={() => window.print()}>Print sheet</button></nav>
        <div className="sheet-kicker">Roast Log · {machine.name} · {unsaved ? "Not saved yet" : `Version ${plan.revision ?? 0}`}</div>
        <h1>{lot}</h1>
        <p>{sheet?.objective?.label ?? "No goal"} · {sheet?.experimental ? "Test roast · " : ""}
          {issues.length ? STATUS["Needs review"] : STATUS[result.status]}</p>
        {issues.length > 0 && <aside>{issues.join(" ")}</aside>}
        <p className="sheet-setup"><strong>Charge BT {plan.chargeC == null ? "not set" : plan.chargeC + " °C"}</strong>
          {limit != null && <> · <strong>Drop limit {limit} °C</strong></>}
          <br />{plan.grams} g green · {slotGrams == null ? "No batch size" : `${slotGrams} g batch size`}
          · BT probe {machine.btProbe ?? "name not set on the Roasters page"}
          {constant && <span> · {drum.name} {initial}{drum.unit === "level" ? "" : " " + drum.unit}</span>}
          {grid && <><br />Guides {grid.startC}–{grid.endC} °C · {PATTERN_LABEL[grid.pattern]}</>}</p>
        {canFilter && <div className="sheet-filter">
          <div role="radiogroup" aria-label="Show steps">
            <label><input type="radio" name={viewName} checked={actionsOnly} onChange={() => setActionsOnly(true)} /> Actions only</label>
            <label><input type="radio" name={viewName} checked={!actionsOnly} onChange={() => setActionsOnly(false)} /> Full grid</label>
          </div>
        </div>}
        {canFilter && <p className="sheet-shown" aria-live="polite">
          {actionsOnly ? `Showing only the steps where you change a setting, plus events, notes and Drop. ${all.length - shown.length} rows that keep the same settings are hidden.`
            : "Every guide and step shown"}</p>}
        {projection && projection.notices.length > 0 && <ul className="sheet-notices">
          {projection.notices.map((line, i) => <li key={i}>{line}</li>)}</ul>}
        <table>
          <thead>
            {limit != null && <tr><th className="hard-limit" colSpan={span}>Drop by {limit} °C even if a step says later.</th></tr>}
            {preFC.size > 0 && <tr><th className="fc-rule" colSpan={span}><strong>Early first crack</strong> · Skip the steps marked Before FC only and go to the FC steps. Keep any Rising BT step after FC and the Drop step. Hold keeps the last setting you actually used.</th></tr>}
            <tr><th>When</th>{controls.map(c => {
              const panel = panelName(c, roaster.id);
              return <th key={c.id}>{panel ?? c.name}<small>{panel ? `${c.name} ${c.unit}` : c.unit}</small></th>;
            })}<th>Target</th></tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
        <p className="sheet-key">↑ Rising BT · Hold keeps the setting above · ? not known
          {projection && <> · <i>Italic</i> rows are guides showing the setting they hold</>}<br />
          Follow the steps in order. If a cue has passed or an event comes early, check the steps still to come. The drop limit always comes first.</p>
        {sheet?.notes && <section><h2>Sheet notes</h2><div className="sheet-notes">{sheet.notes}</div></section>}
      </article>
    </div>, document.body,
  );
}
