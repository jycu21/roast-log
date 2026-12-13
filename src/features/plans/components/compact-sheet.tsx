import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { Plan, Roaster } from "../../../shared/api/contracts";
import { validateManualSheet } from "../../../entities/run-sheet/manual-sheet";
import { formatClock, formatSheetTime, heldSetting, milestoneOf } from "../../../entities/run-sheet/run-sheet";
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
        <p>{sheet?.nominalGrams == null ? "Unassigned" : `${sheet.nominalGrams} g slot`} · {plan.grams} g planned
          <br />Charge {plan.chargeC == null ? "unknown" : plan.chargeC + " °C"} · BT {machine.btProbe ?? "probe unverified"}
          {constant && <span> · {drum.name} {initial} {drum.unit}</span>}</p>
        <table>
          <thead>
            {limit != null && <tr><th className="hard-limit" colSpan={controls.length + 2}>Drop by {limit} °C even if the target time comes later.</th></tr>}
            <tr><th>Trigger</th>{controls.map(c => <th key={c.id}>{header(c.id, c.name)}<small>{c.unit}</small></th>)}<th>Target</th></tr>
          </thead>
          <tbody>{plan.rows.map((row, i) => {
            const mark = milestoneOf(row);
            const drumStep = drum && !constant && (i === 0 || heldSetting(plan.rows, i - 1, drum.id) !== heldSetting(plan.rows, i, drum.id));
            return <tr key={row.id} className={mark === "DROP" ? "drop-step" : ""}>
              <td>{mark === "DROP" && <strong>Drop · </strong>}{formatSheetTime(row.time)}
                {drumStep && <small>{drum.name} {row.settings[drum.id] ?? "?"} {drum.unit}</small>}</td>
              {controls.map(c => <td key={c.id}>{row.settings[c.id] ?? (heldSetting(plan.rows, i, c.id) === null ? "?" : "Hold")}</td>)}
              <td>{[row.stage, row.targetSeconds == null ? null : formatClock(row.targetSeconds),
                row.targetC == null ? null : `${row.targetC} °C`, row.watchFor].filter(Boolean).join(" · ") || "—"}</td>
            </tr>;
          })}</tbody>
        </table>
        <p className="sheet-key">↑ Rising BT · Hold keeps the preceding setting · ? Unknown<br />
          Follow the printed order. If a cue has passed or an event arrives early, review the remaining steps manually. Hard limits always take priority.</p>
        {sheet?.notes && <section><h2>Sheet notes</h2><div className="sheet-notes">{sheet.notes}</div></section>}
      </article>
    </div>, document.body,
  );
}
