import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { authoredSteps, preCrackSteps, type Projection } from "../../../entities/run-sheet/checkpoint-grid";
import { formatClock, formatSheetTime, heldSettings, milestoneOf, type RowDiff } from "../../../entities/run-sheet/run-sheet";
import { blankRow, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { stageColour } from "../../../entities/run-sheet/steps-across";
import { panelName } from "../../../entities/run-sheet/setting-bands";
import { btOfStep, cellKey, firstCrackIndex, halfway, kindOf, moveToBt, stepLabel, stepName } from "../lib/steps";
import { dividers, phaseOfStage, withPhaseStages, type Expected } from "../lib/milestones";

const isBad = (text: string) => text.trim() !== "" && !Number.isFinite(Number(text));

/**
 * A setting as typed. Blank holds the setting above. Anything else must be a
 * number: text that is not one stays on screen, is never saved, and is
 * reported through `flag` so the plan can refuse to save or show the sheet.
 * A changed setting shows the starting sheet's value under it.
 */
function SettingField({ value, held, label, changed, was, typed, commit, flag, select }: {
  value: number | null; held: number | null; label: string; changed: boolean;
  /** The starting sheet's value, when this one differs from it. */
  was: string | null;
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
  const field = !commit
    ? <span className={value === null ? "plan-cell held" : changed ? "plan-cell chg" : "plan-cell"} aria-label={label}>{value ?? held ?? "?"}</span>
    : <input className={changed ? "in chg" : "in"} aria-label={label} inputMode="decimal" autoComplete="off" value={text}
      aria-invalid={bad || undefined} placeholder={held === null ? "?" : String(held)} onFocus={select}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        if (next.trim() === "") commit(null);
        else if (Number.isFinite(Number(next))) commit(Number(next));
      }} />;
  return <span className="plan-cellbox">{field}<small className="plan-was">{was === null ? "" : `was ${was}`}</small></span>;
}

/** A step's BT, typed in its header. It moves the step into BT order on Enter or on leaving the field. */
function BtField({ c, label, select, commit }: { c: number; label: string; select: () => void; commit: (c: number) => boolean }) {
  const [text, setText] = useState(String(c));
  const [seen, setSeen] = useState(c);
  if (seen !== c) { setSeen(c); setText(String(c)); }
  const done = () => {
    const next = Number(text.trim());
    if (text.trim() === String(c)) return;
    if (!(Number.isFinite(next) && next > 0 && next < 300) || !commit(next)) setText(String(c));
  };
  return <input className="plan-bt" aria-label={label} inputMode="decimal" autoComplete="off" value={text} onFocus={select}
    onChange={(event) => setText(event.target.value)} onBlur={done}
    onKeyDown={(event) => {
      if (event.key === "Enter") event.currentTarget.blur();
      if (event.key === "Escape") { setText(String(c)); event.currentTarget.blur(); }
    }} />;
}

/** A rising BT step reads "↑ 140 °C": the column is headed Rising BT °C, and a phone has no room for more. */
const shortLabel = (row: RunSheetRow) => {
  const label = stepLabel(row);
  return row.time.kind === "BT" && label === `BT ↑ ${row.time.c} °C` ? `↑ ${row.time.c} °C` : label;
};

/** Two stage names for one phase, such as Dev and Development, count as the same stage. */
const sameStage = (a: string, b: string) => a === b || (phaseOfStage(a) !== null && phaseOfStage(a) === phaseOfStage(b));

/** An expected BT, typed in a divider. Blank clears it. It is checked on Enter or on leaving the field. */
function MilestoneField({ c, label, commit }: { c: number | null; label: string; commit: (c: number | null) => boolean }) {
  const shown = c === null ? "" : String(c);
  const [text, setText] = useState(shown);
  const [seen, setSeen] = useState(c);
  if (seen !== c) { setSeen(c); setText(shown); }
  const done = () => {
    const typed = text.trim();
    if (typed === shown) return;
    const next = typed === "" ? null : Number(typed);
    if ((next !== null && !Number.isFinite(next)) || !commit(next)) setText(shown);
  };
  return <input className="plan-bt plan-div-in" aria-label={label} inputMode="numeric" autoComplete="off" value={text} placeholder="?"
    onChange={(event) => setText(event.target.value)} onBlur={done}
    onKeyDown={(event) => {
      if (event.key === "Enter") event.currentTarget.blur();
      if (event.key === "Escape") { setText(shown); event.currentTarget.blur(); }
    }} />;
}

const DIVIDERS = {
  dryEnd: { phase: "Maillard", event: "dry end", aka: "Colour change" },
  firstCrack: { phase: "Development", event: "first crack", aka: "Start of crack" },
} as const;

/**
 * Where a phase starts: dry end before Maillard, first crack before
 * development. It holds the BT where the plan expects it, and what the
 * starting roast reached it at. Steps fall into the phase their BT is in.
 */
function Divider({ which, c, reached, from, commit }: {
  which: keyof Expected; c: number | null; reached: number | null; from: string | null;
  commit?: (c: number | null) => boolean;
}) {
  const { phase, event, aka } = DIVIDERS[which];
  const label = `Expected ${event} BT, °C`;
  const note = reached !== null && from ? `${from} reached it at ${reached} °C` : c === null ? "Type the BT where you expect it" : "";
  return (
    <li className="plan-div" style={{ "--stage": stageColour(phase) } as CSSProperties} aria-label={`${phase} starts at ${event}`}>
      <span className="plan-div-hd"><span className="plan-div-phase">{phase}</span><span className="plan-div-at"> starts at {event}</span></span>
      <span className="plan-div-bt"><span aria-hidden="true">↑</span>
        {commit ? <MilestoneField c={c} label={label} commit={commit} /> : <span className="plan-div-ro" aria-label={label}>{c ?? "?"}</span>}</span>
      <span className="plan-div-what"><strong>Expect {event}<span className="plan-div-here"> here</span></strong><span>{aka}</span></span>
      <small className="plan-div-note">{note}</small>
    </li>
  );
}

const Pencil = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17l1-4L14 3l3 3L7 16z M12 5l3 3" /></svg>;

/**
 * The run sheet on the plan page. On a wide screen steps run left to right,
 * one column a step: its stage as a colour bar, its BT typed in the header,
 * then one field a control. Hovering a step shows its × and a + that adds a
 * step halfway to the one before. On a phone each step is a line, and the
 * selected step shows + Step before, + Step after and Remove under it.
 * Guides from the grid are dotted and only become steps once a setting is
 * typed into one.
 */
export function PlanSteps({ projection, controls, roasterId, probe, diffs, hidden, selected, select, edit, change, drafts, draft, upper, notify,
  expected, reached, from, setExpected }: {
  projection: Projection<RunSheetRow>;
  controls: readonly RoasterControl[];
  roasterId: string;
  /** The roaster's BT probe, for new steps. */
  probe: string;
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
  /** The highest BT a step can be added at after the last BT step: the drop limit, or the starting roast's drop. */
  upper?: number | null;
  notify?: (message: string | null) => void;
  /** Where the plan expects dry end and first crack. Given, the sheet is divided into its phases there. */
  expected?: Expected;
  /** What the starting roast reached them at, and its name. */
  reached?: Expected;
  from?: string | null;
  /** Sets an expected BT, or says why it cannot be. Absent when the plan is locked. */
  setExpected?: (which: keyof Expected, c: number | null) => string | null;
}) {
  const rows = projection.rows;
  // Each step shows the phase it sits in, as saving will store it.
  const staged = expected ? withPhaseStages(rows, expected) : rows;
  const at = expected ? dividers(rows, expected) : null;
  const divider = (which: keyof Expected) => (
    <Divider key={`div-${which}`} which={which} c={expected![which]} reached={reached?.[which] ?? null} from={from ?? null}
      commit={setExpected ? (c) => { const issue = setExpected(which, c); notify?.(issue); return issue === null; } : undefined} />
  );
  const crack = firstCrackIndex(rows);
  // Only BT ↑ steps above first crack are skipped when it comes early. Drop and later steps never are.
  const preFC = preCrackSteps(rows, expected?.firstCrack ?? null);
  const save = (next: RunSheetRow[]) => change?.(authoredSteps(projection, next));
  // The stage of the nearest step above with one: a guide typed into, or a new step, takes it.
  const stageAbove = (i: number) => {
    for (let j = i - 1; j >= 0; j--) if (rows[j]!.stage.trim()) return rows[j]!.stage;
    return "";
  };
  const patch = (row: RunSheetRow, controlId: string, value: number | null) => {
    const i = rows.indexOf(row);
    const stage = (row.stage.trim() || !projection.virtualIds.has(row.id)) ? row.stage : stageAbove(i);
    save(rows.map((r) => (r === row ? { ...r, stage, settings: { ...r.settings, [controlId]: value } } : r)));
  };
  // A new step goes halfway between its neighbours, at a BT the cook can then change. One already there is selected instead.
  const insert = (at: number, c: number) => {
    const there = rows.find((r) => r.time.kind === "BT" && r.time.c === c);
    // A guide there becomes a step once a setting is typed into it.
    if (there) { select(there.id); return notify?.(projection.virtualIds.has(there.id) ? null : `There is already a step at ${c} °C.`); }
    const row = { ...blankRow(columnsOf(controls), { kind: "BT", probe, c }), stage: stageAbove(at) };
    save([...rows.slice(0, at), row, ...rows.slice(at)]);
    select(row.id);
    notify?.(null);
  };
  const moveBt = (row: RunSheetRow, c: number) => {
    const next = moveToBt(rows, row.id, c);
    if (next === "taken") { notify?.(`There is already a step at ${c} °C.`); return false; }
    save(next);
    notify?.(null);
    return true;
  };
  // The BT of the nearest shown step on either side: hidden guides do not count.
  const bound = (i: number, by: 1 | -1) => {
    for (let j = i; j >= 0 && j < rows.length; j += by) if (!hidden.has(rows[j]!.id)) return btOfStep(rows[j]!);
    return null;
  };

  let number = 0;
  let skipped = 0;
  let lastStage = "";
  const items: ReactNode[] = [];
  // Hidden steps show as one gap where they were, ended by the next step or divider shown.
  const gap = (key: string) => {
    if (skipped) items.push(<li key={`gap-${key}`} className="plan-gap" aria-hidden="true">⋯ {skipped} hidden</li>);
    skipped = 0;
  };
  const divide = (i: number) => {
    if (!at) return;
    if (i === at.dryEnd) { gap("dry"); items.push(divider("dryEnd")); lastStage = DIVIDERS.dryEnd.phase; }
    if (i === at.firstCrack) { gap("fc"); items.push(divider("firstCrack")); lastStage = DIVIDERS.firstCrack.phase; }
  };
  rows.forEach((row, i) => {
    divide(i);
    const guide = projection.virtualIds.has(row.id);
    if (!guide) number += 1;
    if (hidden.has(row.id)) { skipped += 1; return; }
    gap(row.id);
    const prior = heldSettings(rows, i);
    const diff = diffs?.find((d) => d.row.id === row.id);
    const kind = kindOf(row);
    const name = guide ? `Guide ${stepName(row)}` : stepName(row);
    const own = btOfStep(row);
    const before = own === null || kind === "DROP" ? null : halfway(bound(i - 1, -1), own);
    const after = own === null || kind === "DROP" ? null : halfway(own, i + 1 < rows.length ? bound(i + 1, 1) ?? upper ?? null : upper ?? null);
    const beforeFC = preFC.has(row.id) && !guide;
    const targets = [row.targetSeconds == null ? "" : `Target ${formatClock(row.targetSeconds)}`,
      row.targetC == null ? "" : `Target ${row.targetC} °C`].filter(Boolean).join(" · ");
    // The stage is named once, where it starts; each step carries its colour.
    // A step with no stage (a guide, or one saved before steps took the stage above) sits in the stage above,
    // so the next step does not name that stage again.
    const stage = staged[i]!.stage.trim() || lastStage;
    const opens = stage !== "" && !sameStage(stage, lastStage);
    lastStage = stage;
    const on = row.id === selected;
    const cls = ["plan-step", guide && "guide", kind === "DROP" && "drop", kind === "TP" && "tp", i === crack && "fc",
      preFC.has(row.id) && "pre-fc", on && "on", milestoneOf(row) && kind !== "DROP" && "ms"].filter(Boolean).join(" ");
    const remove = () => { save(authoredSteps(projection, rows).filter((r) => r.id !== row.id)); notify?.(null); };
    // A step at a rising BT has its BT typed in place; any other opens the dialog.
    const typedBt = !!edit && !!change && own !== null && kind === "BT" && !guide;
    const whenCell = !edit ? <span className="plan-when ro">{shortLabel(row)}</span>
      : typedBt && own !== null ? (
        <span className="plan-when bt">
          <span aria-hidden="true">↑</span>
          <BtField c={own} label={`BT for ${name}`} select={() => select(row.id)} commit={(c) => moveBt(row, c)} />
          <button type="button" className="plan-edit" aria-label={`Edit ${name}`} title="Stage, targets and more"
            onClick={() => { select(row.id); edit(row); }}><Pencil /></button>
        </span>
      ) : (
        <button type="button" className="plan-when" aria-label={guide ? `Add a step at ${stepName(row)}` : `Edit ${name}`}
          onClick={() => { select(row.id); edit(row); }}>
          <span>{shortLabel(row)}</span>{diff?.status === "ADDED" && <small className="lbl">New</small>}<Pencil /></button>
      );
    items.push(
      <li key={row.id} className={cls} aria-label={guide ? name : `Step ${number} · ${name}`}>
        <span className={opens ? "plan-stage opens" : "plan-stage"} style={{ "--stage": stage ? stageColour(stage) : "var(--line)" } as CSSProperties} title={stage || undefined}>
          {opens ? stage : <span className="vh">{stage}</span>}</span>
        {change && before !== null && <button type="button" className="plan-ins" aria-label={`Add a step at ${before} °C`} title={`Add a step at ${before} °C`}
          onClick={() => insert(i, before)}>+</button>}
        <span className="plan-whenbox">{whenCell}
          {diff?.timeWas ? <del className="plan-was">was {formatSheetTime(diff.timeWas)}</del>
            : diff?.status === "ADDED" && typedBt ? <small className="plan-was plan-new">new step</small> : null}
          {beforeFC && <small className="plan-fc-tag">Before FC only</small>}</span>
        {controls.map((c) => {
          const changed = !!diff && c.id in diff.settingsWas;
          const was = changed && diff!.status !== "ADDED" ? diff!.settingsWas[c.id] ?? null : null;
          const cell = cellKey(row.id, c.id);
          return <SettingField key={c.id} value={row.settings[c.id] ?? null} held={prior[c.id] ?? null} changed={changed}
            was={changed && diff!.status !== "ADDED" ? (was === null ? "blank" : String(was)) : null}
            label={`${c.name} ${c.unit}${changed ? `, changed from ${was ?? "blank"}` : ""} · ${name}`} typed={drafts?.get(cell)}
            commit={change ? (value) => patch(row, c.id, value) : undefined} select={() => select(row.id)}
            flag={change && draft ? (text) => draft(cell, text) : undefined} />;
        })}
        {change && !guide ? <button type="button" className="plan-x" aria-label={`Remove ${name}`} onClick={remove}>×</button> : <span />}
        {/* On a phone Before FC only sits under the BT instead, so a line here is only for targets. */}
        {(beforeFC || targets) && <small className={targets ? "plan-step-notes" : "plan-step-notes fc-only"}>
          {beforeFC && <span className="plan-fc-note">Before FC only{targets && " · "}</span>}{targets}</small>}
        {change && on && (before !== null || after !== null || !guide) && (
          <span className="plan-acts">
            {before !== null && <button type="button" className="btn2" onClick={() => insert(i, before)}>+ Step before</button>}
            {after !== null && <button type="button" className="btn2" onClick={() => insert(i + 1, after)}>+ Step after</button>}
            {typedBt && <button type="button" className="btn2 plan-acts-edit" aria-label={`Stage and targets · ${name}`} title="Stage, targets and more"
              onClick={() => edit(row)}><Pencil /></button>}
            {!guide && <button type="button" className="btn2 plan-rm" onClick={remove}>Remove</button>}
          </span>
        )}
      </li>,
    );
  });
  divide(rows.length);
  gap("end");

  return (
    <div className="plan-steps" style={{ "--n": controls.length } as CSSProperties}>
      <div className="plan-steps-head lbl" aria-hidden="true">
        <span className="plan-head-stage">Stage</span><span>When<small>Rising BT °C</small></span>{controls.map((c) => {
          const panel = panelName(c, roasterId);
          return <span key={c.id}>{c.name} {c.unit}{panel && <small>{panel}</small>}</span>;
        })}<span />
      </div>
      <ol aria-label="Run sheet">{items}</ol>
    </div>
  );
}
