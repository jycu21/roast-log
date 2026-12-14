import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { authoredSteps, preCrackSteps, type Projection } from "../../../entities/run-sheet/checkpoint-grid";
import { formatClock, heldSettings, milestoneOf, type RowDiff } from "../../../entities/run-sheet/run-sheet";
import { panelName } from "../../../entities/run-sheet/setting-bands";
import { cellKey, firstCrackIndex, kindOf, stepLabel, stepName } from "../lib/steps";

const isBad = (text: string) => text.trim() !== "" && !Number.isFinite(Number(text));

/**
 * A setting as typed. Blank holds the setting above. Anything else must be a
 * number: text that is not one stays on screen, is never saved, and is
 * reported through `flag` so the plan can refuse to save or show the sheet.
 */
function SettingField({ value, held, label, changed, typed, commit, flag, select }: {
  value: number | null; held: number | null; label: string; changed: boolean;
  /** Text that is not a number, kept by the plan while this field was hidden. */
  typed?: string;
  commit?: (value: number | null) => void; flag?: (text: string | null) => void; select: () => void;
}) {
  const [text, setText] = useState(typed ?? (value === null ? "" : String(value)));
  const [seen, setSeen] = useState(value);
  // A value set elsewhere (the step dialog, Reset) replaces the text. Keep what
  // was typed ("62." on the way to "62.5") while it still means the same value.
  if (seen !== value) {
    setSeen(value);
    const same = text.trim() === "" ? value === null : Number(text) === value;
    if (!same) setText(value === null ? "" : String(value));
  }
  const bad = isBad(text);
  useEffect(() => { flag?.(bad ? text : null); }, [bad, text, flag]);
  if (!commit) return <span className={value === null ? "plan-cell held" : changed ? "plan-cell chg" : "plan-cell"} aria-label={label}>
    {value ?? held ?? "?"}</span>;
  return <input className={changed ? "in chg" : "in"} aria-label={label} inputMode="decimal" autoComplete="off" value={text}
    aria-invalid={bad || undefined} placeholder={held === null ? "?" : String(held)} onFocus={select}
    onChange={(event) => {
      const next = event.target.value;
      setText(next);
      if (next.trim() === "") commit(null);
      else if (Number.isFinite(Number(next))) commit(Number(next));
    }} />;
}

const Pencil = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17l1-4L14 3l3 3L7 16z M12 5l3 3" /></svg>;

/**
 * The run sheet on the plan page: one line a step, the trigger as a button
 * that opens the step, then one field a control. Guides from the grid are
 * dotted and only become steps once a setting is typed into one.
 */
export function PlanSteps({ projection, controls, roasterId, diffs, hidden, selected, select, edit, change, drafts, draft }: {
  projection: Projection<RunSheetRow>;
  controls: readonly RoasterControl[];
  roasterId: string;
  /** Setting text that is not a number, by `cellKey`. */
  drafts?: ReadonlyMap<string, string>;
  draft?: (key: string, text: string | null) => void;
  diffs?: readonly RowDiff[];
  hidden: ReadonlySet<string>;
  selected: string | null;
  select: (id: string) => void;
  edit?: (row: RunSheetRow) => void;
  /** The saved steps after an edit, without guides. Absent when the plan is locked. */
  change?: (rows: RunSheetRow[]) => void;
}) {
  const rows = projection.rows;
  const crack = firstCrackIndex(rows);
  // Only BT ↑ steps above first crack are skipped when it comes early. Drop and later steps never are.
  const preFC = preCrackSteps(rows);
  const patch = (row: RunSheetRow, controlId: string, value: number | null) =>
    change?.(authoredSteps(projection, rows.map((r) => (r === row ? { ...r, settings: { ...r.settings, [controlId]: value } } : r))));
  let number = 0;
  let skipped = 0;
  const items: ReactNode[] = [];
  rows.forEach((row, i) => {
    const guide = projection.virtualIds.has(row.id);
    if (!guide) number += 1;
    if (hidden.has(row.id)) { skipped += 1; return; }
    if (skipped) items.push(<li key={`gap-${row.id}`} className="plan-gap" aria-hidden="true">⋯ {skipped} hidden</li>);
    skipped = 0;
    const prior = heldSettings(rows, i);
    const diff = diffs?.find((d) => d.row.id === row.id);
    const kind = kindOf(row);
    const name = guide ? `Guide ${stepName(row)}` : stepName(row);
    const notes = [preFC.has(row.id) && !guide ? "Before FC only" : "", row.stage, row.targetSeconds == null ? "" : `Target ${formatClock(row.targetSeconds)}`,
      row.targetC == null ? "" : `Target ${row.targetC} °C`, row.watchFor].filter(Boolean).join(" · ");
    const cls = ["plan-step", guide && "guide", kind === "DROP" && "drop", kind === "TP" && "tp", i === crack && "fc",
      preFC.has(row.id) && "pre-fc", row.id === selected && "on",
      milestoneOf(row) && kind !== "DROP" && "ms"].filter(Boolean).join(" ");
    items.push(
      <li key={row.id} className={cls} aria-label={guide ? name : `Step ${number} · ${name}`}>
        {edit ? <button type="button" className="plan-when" aria-label={guide ? `Add a step at ${stepLabel(row)}` : `Edit ${name}`}
          onClick={() => { select(row.id); edit(row); }}>
          <span>{stepLabel(row)}</span>{diff?.status === "ADDED" && <small className="lbl">New</small>}<Pencil /></button>
          : <span className="plan-when ro">{stepLabel(row)}</span>}
        {controls.map((c) => {
          const changed = !!diff && c.id in diff.settingsWas;
          const was = changed ? diff!.settingsWas[c.id] : null;
          const cell = cellKey(row.id, c.id);
          return <SettingField key={c.id} value={row.settings[c.id] ?? null} held={prior[c.id] ?? null} changed={changed}
            label={`${c.name} ${c.unit}${changed ? `, changed from ${was ?? "blank"}` : ""} · ${name}`} typed={drafts?.get(cell)}
            commit={change ? (value) => patch(row, c.id, value) : undefined} select={() => select(row.id)}
            flag={change && draft ? (text) => draft(cell, text) : undefined} />;
        })}
        {change && !guide ? <button type="button" className="plan-x" aria-label={`Remove ${name}`}
          onClick={() => change(authoredSteps(projection, rows).filter((r) => r.id !== row.id))}>×</button> : <span />}
        {notes && <small className="plan-step-notes">{notes}</small>}
      </li>,
    );
  });
  if (skipped) items.push(<li key="gap-end" className="plan-gap" aria-hidden="true">⋯ {skipped} hidden</li>);

  return (
    <div className="plan-steps" style={{ "--n": controls.length } as CSSProperties}>
      <div className="plan-steps-head lbl" aria-hidden="true">
        <span>Trigger</span>{controls.map((c) => {
          const panel = panelName(c, roasterId);
          return <span key={c.id}>{c.name} {c.unit}{panel && ` · ${panel}`}</span>;
        })}<span />
      </div>
      <ol aria-label="Run sheet">{items}</ol>
    </div>
  );
}
