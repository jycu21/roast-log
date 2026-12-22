import { useState, type ReactNode } from "react";
import type { RoasterControl, RunSheetRow } from "../../../shared/api/contracts";
import { blankRow, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { fillStagesBefore, formatClock, heldSettings, milestoneOf, parseSheetTime, sameSheetTime, typeTime, type SheetMilestone } from "../../../entities/run-sheet/run-sheet";
import { STEP_KIND_LABEL, formOf, kindOf, limitIssue, placeStep, stepClash, stepName, timeOf, type DropBy, type StepForm, type StepKind } from "../lib/steps";
import { PlanDialog } from "./plan-dialog";

const MAIN: StepKind[] = ["CHARGE", "TP", "BT", "FC", "FC_PLUS", "DROP"];
const OTHER: StepKind[] = ["CLOCK", "WINDOW", "DRY_END", "CUE"];
const DROP_MAIN: { kind: DropBy; label: string }[] = [
  { kind: "FC_PLUS", label: "FC+ time" }, { kind: "BT", label: "Rising BT" }, { kind: "CLOCK", label: "Time from charge" },
];
const DROP_OTHER: { kind: DropBy; label: string }[] = [
  { kind: "FC", label: "First crack" }, { kind: "TP", label: "Turning point" }, { kind: "DRY_END", label: "Dry end" },
  { kind: "WINDOW", label: "BT range" }, { kind: "CUE", label: "Cue" },
];

const HELP: Record<StepKind, string> = {
  CHARGE: "Settings when you load the green coffee.",
  TP: "When the bean temperature stops falling after charge. Comes straight after Charge.",
  BT: "When the rising bean temperature reaches this. Steps sort by temperature.",
  FC: "When you mark first crack. If it comes early, skip the steps marked Before FC only.",
  FC_PLUS: "Time since you marked first crack.",
  DROP: "When to drop the coffee. The drop limit still comes first.",
  CLOCK: "Time from charge. Use this for older time based sheets.",
  WINDOW: "Something to do while the bean temperature is in this range.",
  DRY_END: "When you mark dry end.",
  CUE: "Something you watch for that has no temperature or time.",
};

/** Text typed as a time: digits only, with the colon put in. */
const asTime = (text: string) => typeTime(text, text.length).text;

export interface StepTarget {
  /** The step being edited, or null for a new one. */
  row: RunSheetRow | null;
  /** For a new step: the trigger to start with, and a BT ↑ from a guide. */
  kind?: StepKind;
  value?: string;
  /** Settings typed on a guide before it opened. */
  settings?: Record<string, number | null>;
}

/**
 * Adds or edits one step. The step goes where its trigger puts it, and a
 * step that would land on another one is refused with a reason.
 */
export function StepDialog({ target, rows, controls, probe, maxDropC, dryEndC = null, machine, apply, close }: {
  target: StepTarget;
  /** The saved steps only, without guides. */
  rows: readonly RunSheetRow[];
  controls: readonly RoasterControl[];
  probe: string;
  maxDropC: number | null;
  /** Where the plan expects dry end: a Dry end step goes there among the BT steps. */
  dryEndC?: number | null;
  machine: string;
  apply: (rows: RunSheetRow[], id: string) => void;
  close: () => void;
}) {
  const { row } = target;
  const [form, setForm] = useState<StepForm>(() => row ? formOf(row) : { ...formOf(null, target.kind ?? "BT"), value: target.value ?? "" });
  const [settings, setSettings] = useState<Record<string, string>>(() => Object.fromEntries(controls.map((c) => {
    const value = (row?.settings ?? target.settings)?.[c.id];
    return [c.id, value == null ? "" : String(value)];
  })));
  const [stage, setStage] = useState(row?.stage ?? "");
  // Watch for is no longer asked for: it only ever repeated the trigger. A saved one, often an import note, is kept as it was.
  const watchFor = row?.watchFor ?? "";
  const [targetTime, setTargetTime] = useState(row?.targetSeconds == null ? "" : formatClock(row.targetSeconds));
  const [targetC, setTargetC] = useState(row?.targetC == null ? "" : String(row.targetC));
  const [mark, setMark] = useState<SheetMilestone | "">(() => {
    const own = row ? milestoneOf(row) : null;
    return own === null || own === "DROP" ? "" : own;
  });
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<StepForm>) => { setForm((was) => ({ ...was, ...patch })); setProblem(null); };

  const others = rows.filter((r) => r.id !== row?.id);
  const taken = (kind: StepKind) => others.some((r) => kindOf(r) === kind);
  const index = rows.findIndex((r) => r.id === row?.id);
  // Held values come from the steps above where this step would go.
  const draft = timeOf(form, probe);
  const where = "time" in draft ? placeStep(others, { ...(row ?? blankRow(columnsOf(controls), draft.time)), time: draft.time, milestone: draft.drop ? "DROP" : null }, dryEndC) : null;
  const held = where === null ? {} : heldSettings(where, where.findIndex((r) => !others.includes(r)));

  const submit = () => {
    const parsed = timeOf(form, probe);
    if ("error" in parsed) return setProblem(parsed.error);
    const values: Record<string, number | null> = {};
    for (const c of controls) {
      const text = settings[c.id]!.trim();
      if (text !== "" && !Number.isFinite(Number(text))) return setProblem(`${c.name} must be a number.`);
      values[c.id] = text === "" ? null : Number(text);
    }
    const seconds = targetTime.trim() === "" ? undefined : parseSheetTime(targetTime);
    if (seconds === null || seconds?.kind === "FC") return setProblem("Use m:ss for the target time.");
    const bt = targetC.trim() === "" ? undefined : Number(targetC);
    if (bt !== undefined && !(bt > 0)) return setProblem("Use a positive target temperature.");
    const base = row ?? blankRow(columnsOf(controls), parsed.time);
    const { targetSeconds: _s, targetC: _c, ...rest } = base;
    const next: RunSheetRow = {
      ...rest, time: parsed.time, settings: { ...base.settings, ...values }, stage, watchFor,
      ...(seconds === undefined ? {} : { targetSeconds: seconds.seconds }), ...(bt === undefined ? {} : { targetC: bt }),
      milestone: parsed.drop ? "DROP" : mark || null,
    };
    const clash = stepClash(rows, next, row?.id ?? null) ?? limitIssue(next.time, parsed.drop, maxDropC);
    if (clash) return setProblem(clash);
    const moved = row === null || !sameSheetTime(row.time, next.time) || kindOf(row) !== kindOf(next);
    let result = moved ? placeStep(others, next, dryEndC) : rows.map((r) => (r.id === next.id ? next : r));
    // A new mark moves off any other step, and every step keeps its mark explicitly from then on.
    if ((row ? milestoneOf(row) : null) !== next.milestone)
      result = result.map((r) => r.id === next.id ? r
        : { ...r, milestone: next.milestone && milestoneOf(r) === next.milestone ? null : milestoneOf(r) });
    if (stage.trim() !== "" && stage !== row?.stage) result = fillStagesBefore(result, result.findIndex((r) => r.id === next.id));
    apply(result, next.id);
  };

  const move = (by: -1 | 1) => {
    const to = index + by;
    if (row === null || to < 0 || to >= rows.length) return;
    const next = [...rows];
    [next[index], next[to]] = [next[to]!, next[index]!];
    apply(next, row.id);
  };

  const timeField = (label: string, optional = false) => (
    <label className="plan-f"><span className="lbl">{label}</span>
      <input className="in" inputMode="numeric" autoComplete="off" placeholder={optional ? "Optional" : "m:ss"} value={form.value}
        onChange={(event) => set({ value: asTime(event.target.value) })} /></label>
  );
  const btField = (label: string) => (
    <label className="plan-f"><span className="lbl">{label}</span>
      <input className="in" inputMode="decimal" autoComplete="off" placeholder="e.g. 142" value={form.value}
        onChange={(event) => set({ value: event.target.value })} /></label>
  );
  const drop = form.kind === "DROP";
  /** The fields for a trigger. A Drop shows the fields of what it drops by. */
  const fields = (kind: StepKind): ReactNode => {
    switch (kind) {
      case "BT": return btField(drop ? "Drop BT · °C" : "Rising BT · °C");
      case "FC_PLUS": return timeField("Time after FC · m:ss");
      case "CLOCK": return timeField("Time from charge · m:ss");
      case "TP": case "FC": case "DRY_END": return timeField("Time after event · m:ss", true);
      case "WINDOW": return <div className="plan-pair plan-span">
        {btField("From · °C")}
        <label className="plan-f"><span className="lbl">To · °C</span>
          <input className="in" inputMode="decimal" value={form.high} onChange={(event) => set({ high: event.target.value })} /></label>
        <label className="plan-f plan-span"><span className="lbl">What to do</span>
          <input className="in" placeholder="What to do" value={form.text} onChange={(event) => set({ text: event.target.value })} /></label>
      </div>;
      case "CUE": return <label className="plan-f"><span className="lbl">Cue</span>
        <input className="in" placeholder="Cue" value={form.text} onChange={(event) => set({ text: event.target.value })} /></label>;
      default: return null;
    }
  };

  return (
    <PlanDialog title={row ? `Edit step · ${stepName(row)}` : "Add step"} close={close} kicker={<span className="lbl">{machine}</span>}>
      <form className="plan-step-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <div className="plan-pair">
          <label className="plan-f"><span className="lbl">When</span>
            <select className="in" value={form.kind} autoFocus onChange={(event) => set({ kind: event.target.value as StepKind, value: "", high: "", text: "" })}>
              {MAIN.map((kind) => (
                <option key={kind} value={kind} disabled={kind !== form.kind && (kind === "CHARGE" || kind === "DROP") && taken(kind)}>
                  {STEP_KIND_LABEL[kind]}</option>
              ))}
              <optgroup label="Other options">
                {OTHER.map((kind) => <option key={kind} value={kind}>{STEP_KIND_LABEL[kind]}</option>)}
              </optgroup>
            </select></label>
          {form.kind === "DROP" ? <label className="plan-f"><span className="lbl">Drop by</span>
            <select className="in" value={form.dropBy} onChange={(event) => set({ dropBy: event.target.value as DropBy, value: "", high: "", text: "" })}>
              {DROP_MAIN.map((d) => <option key={d.kind} value={d.kind}>{d.label}</option>)}
              <optgroup label="Other options">{DROP_OTHER.map((d) => <option key={d.kind} value={d.kind}>{d.label}</option>)}</optgroup>
            </select></label> : fields(form.kind)}
        </div>
        {form.kind === "DROP" && fields(form.dropBy)}
        <p className="plan-note">{HELP[form.kind]}{form.kind === "DROP" && form.dropBy !== "FC_PLUS" && form.dropBy !== "FC" ? " This does not wait for first crack." : ""}</p>

        <div className="plan-ctrls" style={{ gridTemplateColumns: `repeat(${Math.max(1, controls.length)}, minmax(0, 1fr))` }}>
          {controls.map((c) => (
            <label key={c.id} className="plan-f"><span className="lbl">{c.name} {c.unit}</span>
              <input className="in" inputMode="decimal" autoComplete="off" value={settings[c.id]}
                placeholder={held[c.id] == null ? "?" : String(held[c.id])}
                onChange={(event) => { setSettings((was) => ({ ...was, [c.id]: event.target.value })); setProblem(null); }} /></label>
          ))}
        </div>
        <p className="plan-note">{form.kind === "CHARGE" ? "Leave a setting blank if you do not know it." : "Leave a setting blank to keep its previous value, shown in grey."}</p>

        <details className="plan-more">
          <summary>Stage, targets and notes</summary>
          <div className="plan-pair">
            <label className="plan-f"><span className="lbl">Stage</span><input className="in" value={stage} onChange={(event) => setStage(event.target.value)} /></label>
            {form.kind !== "DROP" && <label className="plan-f"><span className="lbl">Marks</span>
              <select className="in" value={mark} onChange={(event) => setMark(event.target.value as SheetMilestone | "")}>
                <option value="">None</option><option value="DRY_END">Dry end</option><option value="FIRST_CRACK">First crack</option>
              </select></label>}
            <label className="plan-f"><span className="lbl">Target time · m:ss</span>
              <input className="in" inputMode="numeric" value={targetTime} onChange={(event) => setTargetTime(asTime(event.target.value))} /></label>
            <label className="plan-f"><span className="lbl">Target BT · °C</span>
              <input className="in" inputMode="decimal" value={targetC} onChange={(event) => setTargetC(event.target.value)} /></label>
          </div>
          <p className="plan-note">Targets are what you aim for. They are not limits and are not recorded as readings.</p>
        </details>

        <p role="alert" className="plan-error">{problem}</p>
        <div className="plan-dialog-actions">
          {row && <span className="plan-dialog-left">
            <button type="button" className="btn2" disabled={index <= 0} onClick={() => move(-1)} aria-label="Move step earlier">↑</button>
            <button type="button" className="btn2" disabled={index < 0 || index >= rows.length - 1} onClick={() => move(1)} aria-label="Move step later">↓</button>
            <button type="button" className="btn2" onClick={() => apply(rows.filter((r) => r.id !== row.id), "")}>Remove step</button>
          </span>}
          <button type="button" className="btn2" onClick={close}>Cancel</button>
          <button type="submit" className="btn">{row ? "Apply changes" : "Add step"}</button>
        </div>
      </form>
    </PlanDialog>
  );
}
