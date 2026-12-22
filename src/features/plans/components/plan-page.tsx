import { CompactSheet } from "./compact-sheet";
import { needsTypedSheet, snapshotMachine, validateManualSheet } from "../../../entities/run-sheet/manual-sheet";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, redirect, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { CheckpointGrid, Lot, LotProfile, Plan, PlanFields, RoastRecord, RoastSummary, Roaster, RunSheetRow, SheetContext } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { LoadFailed, PageBand } from "../../../shared/ui/poster/page";
import { useCanEdit } from "../../../shared/session/can-edit";
import { reviewedSheet } from "../../../entities/run-sheet/execution";
import { blankRow, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { PATTERN_LABEL, preCrackSteps, projectCheckpoints } from "../../../entities/run-sheet/checkpoint-grid";
import "./plan-editor.css";
import { changeLines, diffRunSheet, heldSetting, milestoneOf } from "../../../entities/run-sheet/run-sheet";
import { formatDay, lotTitle, parseDay } from "../../../entities/roast-log/display";
import {
  defaultGrid, gridFits, gridPresets, parseCharge, planSources, planStarts, presetKey, roastSources, sourceWord, startingGrams,
  type PlanSource, type PlanSourceKind, type PlanStart, type RoastSource,
} from "../lib/plan";
import { cellRow, stepLabel, type StepKind } from "../lib/steps";
import { localDay } from "../../../shared/lib/local-day";
import { ConfirmDialog, type Confirm } from "./plan-dialog";
import { PlanChart } from "./plan-chart";
import { PlanBtChart, drawsByBt } from "./plan-bt-chart";
import { PHONE, useMediaQuery } from "../../../shared/ui/use-media-query";
import { PlanSteps } from "./plan-steps";
import { StepDialog, type StepTarget } from "./step-dialog";
import { AdjustRange, TargetsCard, parseTargets, targetTextOf } from "./plan-targets";
import { expectedIssue, milestonesOf, withPhaseStages, type Expected } from "../lib/milestones";

export type PlanTarget =
  | { kind: "new"; lotId: string; grams?: number; roasterId?: string }
  | { kind: "edit"; planId: string };

const today = () => localDay(new Date());

const loadPlan = (target: PlanTarget) => async () => {
  const plan = target.kind === "edit" ? await api.plan(target.planId) : null;
  const lotId = plan?.lotId ?? (target.kind === "new" ? target.lotId : "");
  const [lot, profiles, lots, roasts, open] = await Promise.all([
    api.greenLot(lotId),
    api.lotProfiles(lotId),
    plan === null ? api.greenLots().then((list) => list.lots) : [],
    api.roastRecords(), api.openPlans(),
  ]);
  const objectives = new Map<string, string>();
  for (const { sheet } of [...open, ...roasts]) {
    if (sheet?.objective && !objectives.has(sheet.objective.key)) objectives.set(sheet.objective.key, sheet.objective.label);
  }
  return { plan, lot, profiles, lots, roasts, objectives };
};

/**
 * For Plan a roast in the header, which has no lot in hand: start the plan on
 * the newest lot (the plan page offers the others), or add a lot when there is
 * none. On a failed load it returns, and the plan page shows the failure.
 */
export async function planForNewestLot(search: { grams?: number; roasterId?: string }): Promise<void> {
  const lots = await api.greenLots().then((list) => list.lots, () => null);
  if (lots === null) return;
  const [newest] = lots;
  throw newest === undefined
    ? redirect({ to: "/green-lots/new", replace: true })
    : redirect({ to: "/plans/new", search: { ...search, lotId: newest.id }, replace: true });
}

/** Plan the roast: a new plan for a lot, or an existing one until its roast is recorded. */
export const planResource = (target: PlanTarget) => ({
  key: target.kind === "edit" ? `plan:${target.planId}` : `plan:new:${target.lotId}:${target.grams ?? ""}:${target.roasterId ?? ""}`,
  load: loadPlan(target),
}) satisfies ResourceSpec<unknown>;

export function PlanPage({ target }: { target: PlanTarget }) {
  const spec = planResource(target);
  const { resource, reload } = useResource(spec.load, spec.key);
  const { roasters, current, byId } = useCurrentRoaster();
  const navigate = useNavigate();

  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state === "failed") return null;
  const { plan, lot, profiles, lots, roasts } = resource.data;
  const roasterId = plan?.roasterId ?? (target.kind === "new" ? target.roasterId : undefined) ?? current?.id;
  // A saved plan keeps its roaster after it is deleted; a new one goes on a roaster on the list.
  const roaster = plan ? byId(plan.roasterId) : roasters.data.find((r) => r.id === roasterId) ?? current ?? undefined;
  if (roaster === undefined) return null;
  const asked = target.kind === "new" ? target.grams : undefined;
  const grams = plan?.grams ?? asked ?? startingGrams(roaster, profiles);
  return (
    <PlanEditor key={spec.key} objectives={resource.data.objectives} lot={lot} profiles={profiles} roasts={roasts} roasters={roasters.data} roaster={roaster} plan={plan} grams={grams}
      lots={plan === null ? lots : []} openLot={(lotId, onRoaster) => void navigate({ to: "/plans/new", search: { lotId, roasterId: onRoaster }, replace: true })} />
  );
}

interface SheetStart {
  kind: PlanSourceKind | "ROAST";
  rows: RunSheetRow[];
  roastId: string | null;
  /** The charge the start came with. Typing another one counts as an edit. */
  chargeC: number | null;
}

const startOf = (source: PlanSource): SheetStart => ({ kind: source.kind, rows: source.rows, roastId: source.roastId, chargeC: source.chargeC });
const chargeText = (value: number | null) => (value === null ? "" : String(value));

/** A grid end: whole degrees, 1 to 999. */
const wholeC = (text: string): number | null => (/^\d{1,3}$/.test(text.trim()) && Number(text) >= 1 ? Number(text) : null);

const STATUS: Record<string, string> = { Executable: "Ready to roast", "Needs review": "Check before roasting", Invalid: "Fix before saving" };

function PlanEditor({
  objectives, lot, profiles, roasts, roasters, roaster: initialRoaster, plan, grams: initialGrams, lots, openLot,
}: {
  objectives: Map<string, string>;
  lot: Lot;
  profiles: readonly LotProfile[];
  /** Every finished roast, any lot, roaster or size: this lot's are offered first. */
  roasts: readonly RoastSummary[];
  roasters: readonly Roaster[];
  /** The roaster the plan starts on; a start picked later can move it to another. */
  roaster: Roaster;
  plan: Plan | null;
  grams: number | null;
  /** Lots a new plan can move to. Empty once the plan is saved. */
  lots: readonly Lot[];
  /** Opens a new plan for another lot, on the roaster this plan is on. */
  openLot: (lotId: string, roasterId: string) => void;
}) {
  const navigate = useNavigate();
  const firstSource = (grams: number | null) => (grams === null ? null : planSources(initialRoaster, grams, profiles)[0]!);
  const [grams, setGrams] = useState(initialGrams);
  const [roasterId, setRoasterId] = useState(initialRoaster.id);
  const roaster = roasters.find((r) => r.id === roasterId) ?? initialRoaster;
  const [start, setStart] = useState<SheetStart>(() =>
    plan ? { kind: plan.sourceKind, rows: plan.sourceRows, roastId: plan.sourceRoastId, chargeC: plan.chargeC }
      : startOf(firstSource(initialGrams) ?? planSources(initialRoaster, 0, [])[0]!),
  );
  const [rows, setRows] = useState<RunSheetRow[]>(() => plan?.rows ?? start.rows);
  const [charge, setCharge] = useState(() => chargeText(plan ? plan.chargeC : start.chargeC));
  const [dayText, setDayText] = useState(() => formatDay(plan?.plannedFor ?? today()));
  const [invalid, setInvalid] = useState<readonly ("charge" | "limit" | "day" | "grams")[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState<string | null>(null);
  const [sourceContext, setSourceContext] = useState<{ roasterId: string; grams: number } | null>(null);
  const [view, setView] = useState(false);
  const [slot, setSlot] = useState(plan?.sheet?.slotId ?? "");
  const [weight, setWeight] = useState(initialGrams == null ? "" : String(initialGrams));
  const [notes, setNotes] = useState(plan?.sheet?.notes ?? "");
  const [experimental, setExperimental] = useState(plan?.sheet?.experimental ?? false);
  const [objectiveKey, setObjectiveKey] = useState(plan?.sheet?.objective?.key ?? "");
  const [newKey] = useState(() => crypto.randomUUID());
  const [label, setLabel] = useState(plan?.sheet?.objective?.label ?? "");
  const [limit, setLimit] = useState(plan?.sheet?.maxDropC?.toString() ?? "");
  const [targetText, setTargetText] = useState(() => targetTextOf(plan?.targets));
  // Expected dry end and first crack BTs as set on this plan. One not set here follows the roast the sheet starts from.
  const [expectedSet, setExpectedSet] = useState<Partial<Expected>>(() => plan?.milestones
    ? { dryEnd: plan.milestones.dryEndC ?? null, firstCrack: plan.milestones.firstCrackC ?? null } : {});
  const [reviewed, setReviewed] = useState(false);
  const [checkpoints, setCheckpoints] = useState<CheckpointGrid | undefined>(() => plan ? plan.sheet?.checkpoints : defaultGrid(initialRoaster));
  const [gridChosen, setGridChosen] = useState(!!plan?.sheet?.checkpoints);
  const [custom, setCustom] = useState(() => {
    const grid = plan?.sheet?.checkpoints;
    return { pattern: grid?.pattern ?? "05" as CheckpointGrid["pattern"], startC: String(grid?.startC ?? 130), endC: String(grid?.endC ?? 198), open: false };
  });
  const [gridError, setGridError] = useState<string | null>(null);
  const [actionsOnly, setActionsOnly] = useState(false);
  const [choosing, setChoosing] = useState(() => plan === null && !profiles.length && !roasts.some((r) => r.lotId === lot.id && !r.draft));
  const [selected, setSelected] = useState<string | null>(null);
  const [stepTarget, setStepTarget] = useState<StepTarget | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [gridId] = useState(() => `guide-${crypto.randomUUID()}`);
  // Setting text that is not a number, by step and control. It is never saved, and it blocks Save and View sheet.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(() => new Map());
  // A new sheet (another start, Reset) redraws the fields, so no old typing is left on screen.
  const [sheetKey, setSheetKey] = useState(0);
  const freshSheet = () => { setDrafts(new Map()); setSheetKey((k) => k + 1); };
  const draftCell = useCallback((key: string, text: string | null) => setDrafts((was) => {
    if ((was.get(key) ?? null) === text) return was;
    const next = new Map(was);
    if (text === null) next.delete(key); else next.set(key, text);
    return next;
  }), []);
  // Everything a save would send, as loaded. Unsaved means it differs from this, not from the starting sheet.
  const snapshotOf = () => JSON.stringify([roasterId, weight.trim(), slot, limit.trim(), objectiveKey, label, notes, experimental, dayText.trim(),
    checkpoints ?? null, gridChosen, start.kind, start.roastId, start.rows, charge.trim(), rows, targetText, expectedSet]);
  const [loaded] = useState(snapshotOf);
  // The sheet as it is now, for a roast fetched while the user keeps editing.
  const latest = useRef({ rows, charge });
  useEffect(() => { latest.current = { rows, charge }; });
  const request = useRef(0);

  const selectedRoast = start.kind === "ROAST" ? roasts.find(r => r.id === start.roastId) : null;
  const phone = useMediaQuery(PHONE);
  // Why a typed BT or a new step was refused, shown by the run sheet.
  const [stepMsg, setStepMsg] = useState<string | null>(null);
  // The roast the starting sheet came from (for a saved profile, the roast it was saved from): its phases and markers go on the chart.
  const [sourceRoast, setSourceRoast] = useState<RoastRecord | null>(null);
  const sourceRoastId = start.kind === "ROAST" || start.kind === "PROFILE" ? start.roastId ?? null : null;
  useEffect(() => {
    let live = true;
    if (!sourceRoastId) { setSourceRoast(null); return; }
    api.roastRecord(sourceRoastId).then((record) => { if (live) setSourceRoast(record); }, () => { if (live) setSourceRoast(null); });
    return () => { live = false; };
  }, [sourceRoastId]);
  const reachedC = (c: number | null | undefined) => (c == null ? null : Math.round(c));
  const reached: Expected = { dryEnd: reachedC(sourceRoast?.dryEndTempC), firstCrack: reachedC(sourceRoast?.firstCrackTempC) };
  const expected: Expected = {
    dryEnd: expectedSet.dryEnd !== undefined ? expectedSet.dryEnd : reached.dryEnd,
    firstCrack: expectedSet.firstCrack !== undefined ? expectedSet.firstCrack : reached.firstCrack,
  };
  const setExpected = (which: keyof Expected, c: number | null) => {
    const issue = c === null ? null : expectedIssue(which, c, expected);
    if (issue === null) setExpectedSet((was) => ({ ...was, [which]: c }));
    return issue;
  };
  const differentMachine = !!selectedRoast && selectedRoast.roasterId !== roasterId;
  const selectedSlot = roaster.sizes.find(s => s.slotId === slot);
  const stale = plan?.sheet && plan.sheet.configRevision !== roaster.configRevision;
  const recorded = plan !== null && plan.roastId !== null;
  const canEdit = useCanEdit();
  const locked = recorded || !canEdit;
  const columns = columnsOf(roaster.controls);
  const probe = roaster.btProbe ?? "BT";
  const maxDropC = parseCharge(limit) ?? null;
  const presets = gridPresets(roaster);
  const sheetFields = limit.trim() !== "" || slot !== "" || objectiveKey !== "" || notes.trim() !== "" || experimental || gridChosen;
  // A sheet with BT, event or cue triggers, or any of the fields only a typed sheet keeps, saves its context and is checked.
  const typed = !!plan?.sheet || needsTypedSheet(rows) || sheetFields;
  const validation = validateManualSheet(roaster, rows, parseCharge(charge) ?? null, maxDropC);
  const starts = planStarts(roasters, profiles);
  const previous = roastSources(roasts, lot.id, grams);
  const blank = planSources(roaster, 0, [])[0]!;
  const word = sourceWord(start.kind, roasts.find((r) => r.id === start.roastId)?.number);
  const diff = word === null ? null : diffRunSheet(start.rows, rows, columns);
  const edited = JSON.stringify(rows) !== JSON.stringify(start.rows) || charge.trim() !== chargeText(start.chargeC);
  const day = parseDay(dayText);
  const fits = gridFits(rows);
  const projection = projectCheckpoints(rows, fits ? checkpoints : undefined, probe, maxDropC,
    (time) => blankRow(columns, time, `${gridId}-${time.c}`));
  const badRows = new Set([...drafts.keys()].map(cellRow).filter((id) => projection.rows.some((r) => r.id === id)));
  // A row with a setting that is not a number stays in view, so it is never hidden while it blocks saving.
  const hidden = actionsOnly ? new Set([...projection.passiveIds].filter((id) => !badRows.has(id))) : new Set<string>();
  const currentPreset = presetKey(presets, checkpoints);
  // A plan whose steps start at a BT draws along BT, over the sheet it started from. One that runs on time keeps the step chart.
  const byBt = drawsByBt(rows, roaster.controls, sourceRoast, expected);
  const preFC = preCrackSteps(projection.rows, byBt ? expected.firstCrack : null);
  const customPending = custom.open && (checkpoints === undefined || custom.pattern !== checkpoints.pattern
    || wholeC(custom.startC) !== checkpoints.startC || wholeC(custom.endC) !== checkpoints.endC);
  const dirty = snapshotOf() !== loaded;
  const unsaved = plan === null || dirty;
  // What still needs a look before the sheet is ready, beyond the sheet's own checks.
  const checks = [
    ...(stale && !reviewed ? ["The roaster's controls changed. Check the sheet and tick the box under it."] : []),
    ...(differentMachine ? ["This sheet comes from another roaster."] : []),
  ];

  // Where the source list puts each start: this lot, this roaster at this batch, then everything else.
  const thisLot = [...starts.filter((s) => s.kind === "PROFILE"), ...previous.filter((r) => r.thisLot)];
  const matching = starts.filter((s) => s.kind === "DEFAULT" && s.roasterId === roasterId && s.grams === grams);
  const rest = [...previous.filter((r) => !r.thisLot), ...starts.filter((s) => s.kind === "DEFAULT" && !matching.includes(s))];
  const startName = start.kind === "ROAST" ? (previous.find((r) => r.roastId === start.roastId)?.label ?? "Earlier roast")
    : start.kind === "BLANK" ? blank.label
    : (starts.find((s) => s.kind === start.kind && s.roasterId === roasterId && JSON.stringify(s.rows) === JSON.stringify(start.rows))?.label
      ?? (start.kind === "PROFILE" ? "Saved profile for this lot" : "Roaster default for this size"));
  const startDetail = start.kind === "ROAST" ? previous.find((r) => r.roastId === start.roastId)?.detail
    : start.kind === "BLANK" ? (rows.length ? `Your own steps · ${rows.length}` : "Write your own steps")
    : starts.find((s) => s.label === startName)?.detail;

  /** Runs `act`, first asking when it would replace steps or a charge typed by hand. */
  const guard = (act: () => void, title: string, body = "Its steps and charge replace yours. Green weight, batch size, drop limit, goal and notes stay.") => {
    if (!edited) return act();
    setConfirm({ title, body, yes: "Replace", act });
  };

  /** The guides on another roaster: a preset this roaster has and that one does not is dropped for that roaster's default. */
  const guidesOn = (next: Roaster) => {
    const lost = checkpoints !== undefined && presetKey(presets, checkpoints) !== "custom" && presetKey(gridPresets(next), checkpoints) === "custom";
    return { lost, grid: !gridChosen || lost ? defaultGrid(next) : checkpoints };
  };

  /** What moving the plan to another roaster or batch changes, said before it happens. */
  const moveLines = (next: Roaster, nextGrams: number): string[] => [
    ...(next.id !== roasterId ? [`The plan moves to ${next.name}.`] : []),
    ...(grams !== null && grams !== nextGrams ? [`The green batch changes from ${grams} g to ${nextGrams} g.`] : []),
    ...(slot && next.id !== roasterId ? [`The ${selectedSlot ? `${selectedSlot.grams} g ` : ""}batch size is cleared.`] : []),
    ...(next.id !== roasterId && guidesOn(next).lost ? ["Its temperature guides are removed, because they belong to this roaster."] : []),
  ];

  /** Moves the plan to another roaster or batch. A slot belongs to its roaster, so it only stays on the same one. */
  const moveTo = (next: Roaster, nextGrams: number) => {
    const guides = guidesOn(next);
    setRoasterId(next.id);
    setGrams(nextGrams);
    setWeight(String(nextGrams));
    if (next.id !== roasterId) {
      setSlot("");
      setReviewed(false);
      setCheckpoints(guides.grid);
      if (guides.lost) { setGridChosen(false); setCustom((c) => ({ ...c, open: false })); }
    }
  };

  /** A profile, machine default or blank sheet: its steps and charge. A profile or default on another roaster moves the plan there. */
  const pick = (source: PlanSource | PlanStart) => {
    request.current += 1;
    setFetching(null);
    setError(null);
    setSourceContext(null);
    freshSheet();
    setStart(startOf(source));
    setRows(source.rows);
    setCharge(chargeText(source.chargeC));
    setChoosing(false);
    if ("roasterId" in source) {
      const next = roasters.find((r) => r.id === source.roasterId);
      if (next && (source.roasterId !== roasterId || grams === null)) moveTo(next, source.grams);
      else if (source.grams !== grams) setSourceContext({ roasterId: source.roasterId, grams: source.grams });
    }
  };

  /** Picks a start, first saying what it replaces and what moving to its roaster changes. */
  const choose = (source: PlanSource | PlanStart, title: string) => {
    const next = "roasterId" in source && source.roasterId !== roasterId ? roasters.find((r) => r.id === source.roasterId) : undefined;
    const moves = next && "grams" in source ? moveLines(next, source.grams) : [];
    if (!moves.length) return guard(() => pick(source), title);
    setConfirm({
      title: edited ? title : `Move this plan to ${next!.name}?`,
      body: [edited ? "Its steps and charge replace yours." : "", ...moves, "Drop limit, goal and notes stay."].filter(Boolean).join(" "),
      yes: edited ? "Replace" : "Move plan", act: () => pick(source),
    });
  };

  /** The roast as it was roasted, fetched when picked: its steps and charge. Its roaster and batch only when asked. */
  const pickRoast = async (source: RoastSource) => {
    const id = ++request.current;
    const before = latest.current;
    setFetching(source.roastId);
    try {
      const record = await api.roastRecord(source.roastId);
      if (id !== request.current) return;
      const sheet = record.rows.map(({ why: _why, ...row }) => row);
      if (sheet.length === 0) return setError(`${source.number} has no run sheet to start from.`);
      const apply = () => {
        setError(null);
        freshSheet();
        setStart({ kind: "ROAST", rows: sheet, roastId: source.roastId, chargeC: record.chargeC });
        setRows(sheet);
        setCharge(chargeText(record.chargeC));
        setChoosing(false);
        setSourceContext(record.roasterId && record.chargeGrams && roasters.some(r => r.id === record.roasterId)
          ? { roasterId: record.roasterId, grams: record.chargeGrams } : null);
      };
      // Edits made while it loaded are not replaced without asking.
      const now = latest.current;
      if (now.rows !== before.rows || now.charge !== before.charge)
        setConfirm({ title: `Replace your edits with ${source.number}?`, body: "You changed the sheet while it was loading. Its steps and charge replace yours.", yes: "Replace", act: apply });
      else apply();
    } catch (reason) {
      if (id === request.current) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (id === request.current) setFetching(null);
    }
  };

  const chooseGrid = (key: string) => {
    setGridError(null);
    setGridChosen(true);
    setActionsOnly(false);
    if (key === "custom") return setCustom((c) => ({ ...c, open: true }));
    setCustom((c) => ({ ...c, open: false }));
    setCheckpoints(presets.find((p) => p.key === key)?.grid ?? undefined);
  };
  const applyCustom = () => {
    const startC = wholeC(custom.startC), endC = wholeC(custom.endC);
    if (startC === null || endC === null || startC > endC) return setGridError("Use whole degrees from 1 to 999, with the start at or below the end.");
    setGridError(null);
    setCheckpoints({ pattern: custom.pattern, startC, endC });
  };

  const addStep = (kind: StepKind = "BT") => setStepTarget({ row: null, kind: rows.length ? kind : "CHARGE" });
  const editRow = (row: RunSheetRow) => {
    if (!projection.virtualIds.has(row.id)) return setStepTarget({ row: rows.find((r) => r.id === row.id) ?? null });
    if (row.time.kind === "BT") setStepTarget({ row: null, kind: "BT", value: String(row.time.c) });
  };
  const turn = rows.find((r) => r.time.kind === "EVENT" && r.time.event === "TURN");
  const drop = rows.find((r) => milestoneOf(r) === "DROP");
  const selectedRow = projection.rows.find((r) => r.id === selected) ?? null;

  const sheetContext = (): SheetContext => ({
    version: 2, slotId: slot || null, objective: objectiveKey ? { key: objectiveKey, label: label.trim() } : null,
    notes, maxDropC, experimental, configRevision: roaster.configRevision ?? 0,
    ...(checkpoints && fits ? { checkpoints } : {}),
  });

  /** What typed text is not yet usable. Nothing is saved or shown as ready until it is fixed. */
  const typingProblem = (): string | null => {
    const bad = [...(parseCharge(charge) === undefined ? ["charge" as const] : []), ...(parseCharge(limit) === undefined ? ["limit" as const] : []),
      ...(day === undefined ? ["day" as const] : []), ...(grams === null ? ["grams" as const] : [])];
    setInvalid(bad);
    if (badRows.size) return "Fix the settings marked in red. A setting must be a number, or blank to keep the one above.";
    const badTargets = parseTargets(targetText).bad;
    if (badTargets.length) return `Check the targets: ${badTargets.join(", ")}. Use m:ss, with the start of the range first.`;
    if (bad.length) return `Check the ${bad.map((b) => ({ charge: "charge BT", limit: "drop limit", day: "roast day", grams: "green batch" })[b]).join(", ")}.`;
    if (customPending) return "Press Show guides to use the range you typed, or choose another guide option.";
    return null;
  };

  /** A saved plan nobody changed shows as saved, with the controls it was saved with. A plan being edited is checked first. */
  const viewSheet = () => {
    setError(null);
    if (!unsaved || locked) return setView(true);
    const problem = typingProblem();
    if (problem) return setError(problem);
    setView(true);
  };

  const save = async () => {
    setError(null);
    if (differentMachine) return setError("This sheet comes from another roaster. Use the source roaster and size, or start from a sheet for this roaster.");
    const chargeC = parseCharge(charge);
    const problem = typingProblem();
    if (problem || grams === null) return setError(problem ?? "Check the green batch.");
    if (typed) {
      if (slot && !selectedSlot) return setError(`The ${plan?.sheet?.nominalGrams == null ? "" : plan.sheet.nominalGrams + " g "}batch size was removed from this roaster. Pick another or No batch size.`);
      if (objectiveKey && !label.trim()) return setError("Name the new goal, or pick No goal.");
      if (stale && !reviewed) return setError("The roaster's controls changed. Check the sheet and tick the box below it.");
      if (validation.errors.length) return setError("Fix the run sheet before saving. The problems are listed under it.");
    }
    const fields: PlanFields = {
      sheet: typed ? sheetContext() : undefined,
      lotId: lot.id, roasterId: roaster.id, grams, plannedFor: day ?? null, sourceKind: start.kind,
      sourceRoastId: start.roastId, sourceRows: start.rows, chargeC: chargeC ?? null, rows: byBt ? withPhaseStages(rows, expected) : rows,
      targets: parseTargets(targetText).targets, milestones: byBt ? milestonesOf(expected) : undefined,
    };
    setSaving(true);
    try {
      const saved = plan === null ? await api.createPlan(fields) : await api.savePlan(plan.id, { ...fields, revision: plan.revision });
      void navigate({ to: "/green-lots/$lotId", params: { lotId: saved.lotId } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  };

  // The sheet as it stands, saved or not, for View sheet.
  const draft: Plan = {
    ...(plan ?? { id: "draft", roastId: null, updatedAt: "" }),
    lotId: lot.id, roasterId: roaster.id, grams: grams ?? 0, plannedFor: day ?? null, sourceKind: start.kind,
    sourceRoastId: start.roastId, sourceRows: start.rows, chargeC: parseCharge(charge) ?? null, rows: byBt ? withPhaseStages(rows, expected) : rows,
    milestones: byBt ? milestonesOf(expected) : undefined,
    sheet: { ...sheetContext(), machine: snapshotMachine(roaster) },
    revision: plan?.revision,
  };

  const sourceButton = (key: string, on: boolean, title: string, detail: string | null, act: () => void) => (
    <button key={key} type="button" role="radio" aria-checked={on} className="plan-src" onClick={act}>
      <span>{title}</span>{detail && <small>{detail}</small>}
    </button>
  );
  const startButton = (source: PlanStart) => sourceButton(`${source.kind}:${source.roasterId}:${source.grams}`,
    start.kind === source.kind && roasterId === source.roasterId && JSON.stringify(start.rows) === JSON.stringify(source.rows),
    source.label, source.detail, () => choose(source, `Replace your edits with ${source.label}?`));
  const roastButton = (source: RoastSource) => sourceButton(source.roastId, start.kind === "ROAST" && start.roastId === source.roastId,
    source.label, fetching === source.roastId ? "Loading…" : source.detail,
    () => guard(() => void pickRoast(source), `Replace your edits with ${source.number}?`));

  // Temperature guides: in the run sheet when the plan draws along BT, else with the step chart.
  const guidesSelect = !locked && (
    <label className="plan-guides"><span className="vh">Temperature guides</span>
      <select className="in" value={custom.open ? "custom" : currentPreset} onChange={(event) => chooseGrid(event.target.value)}>
        {presets.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        <option value="custom">Custom range</option>
      </select></label>
  );
  const guidesCustom = (
    <>
          {custom.open && !locked && (
            <div className="plan-custom">
              <label className="plan-f"><span className="lbl">Pattern</span>
                <select className="in" value={custom.pattern} onChange={(event) => setCustom((c) => ({ ...c, pattern: event.target.value as CheckpointGrid["pattern"] }))}>
                  {(Object.keys(PATTERN_LABEL) as CheckpointGrid["pattern"][]).map((p) => <option key={p} value={p}>{PATTERN_LABEL[p]}</option>)}
                </select></label>
              <label className="plan-f"><span className="lbl">From · °C</span>
                <input className="in" inputMode="numeric" value={custom.startC} onChange={(event) => setCustom((c) => ({ ...c, startC: event.target.value }))} /></label>
              <label className="plan-f"><span className="lbl">To · °C</span>
                <input className="in" inputMode="numeric" value={custom.endC} onChange={(event) => setCustom((c) => ({ ...c, endC: event.target.value }))} /></label>
              <button type="button" className="btn2" onClick={applyCustom}>Show guides</button>
              {gridError && <p role="alert" className="plan-error">{gridError}</p>}
            </div>
          )}
    </>
  );

  return (
    <>
      <PageBand
        above={<Link to="/green-lots/$lotId" params={{ lotId: lot.id }} className="lbl">{lotTitle(lot)} /</Link>}
        title={grams === null ? "Plan" : `Plan · ${grams} g`}
        below={`${roaster.name} · for ${day ? formatDay(day) : dayText}`}
        actions={
          <div className="plan-band-actions">
            <div>
              <button type="button" className="btn2" onClick={viewSheet}>View sheet</button>
              {!locked && <button type="button" className="btn" disabled={saving} onClick={() => void save()}>Save plan</button>}
            </div>
            {!locked && <span className="plan-band-note">Choose this plan when you record the roast.</span>}
          </div>
        }
      />
      {view && (plan !== null && (!unsaved || locked)
        ? <CompactSheet plan={plan} lot={lotTitle(lot)} roaster={roasters.find((r) => r.id === plan.roasterId) ?? roaster} close={() => setView(false)} />
        : <CompactSheet plan={draft} lot={lotTitle(lot)} roaster={roaster} unsaved checks={checks} close={() => setView(false)} />)}
      {confirm && <ConfirmDialog confirm={confirm} close={() => setConfirm(null)} />}
      {stepTarget && <StepDialog target={stepTarget} rows={rows} controls={roaster.controls} probe={probe} maxDropC={maxDropC} dryEndC={expected.dryEnd} machine={roaster.name}
        close={() => setStepTarget(null)}
        apply={(next, id) => { setRows(next); setSelected(id || null); setStepTarget(null); }} />}
      {error ? <p role="alert" className="plan-msg bad">{error}</p> : null}
      {recorded ? <p className="plan-msg">This plan is locked because its roast is recorded.</p> : null}

      <div className="plan-grid">
        <section className="card plan-card" aria-labelledby="plan-start">
          <div className="plan-hd"><h2 id="plan-start">Start from</h2>
            {choosing && thisLot.length > 0 && <button type="button" className="plan-link" onClick={() => setChoosing(false)}>Close</button>}</div>
          {lots.length > 0 && !locked && <label className="plan-f"><span className="lbl">Lot</span>
            <select className="in" value={lot.id} onChange={(event) => {
              const next = event.target.value;
              if (dirty || edited)
                setConfirm({ title: `Switch to ${lots.find((l) => l.id === next) ? lotTitle(lots.find((l) => l.id === next)!) : "another lot"}?`,
                  body: `This plan is not saved. Switching lot discards it. The new plan stays on ${roaster.name}.`, yes: "Switch lot", act: () => openLot(next, roasterId) });
              else openLot(next, roasterId);
            }}>
              {lots.map((l) => <option key={l.id} value={l.id}>{lotTitle(l)}</option>)}
            </select></label>}
          {!choosing || locked ? (
            <div className="plan-chosen">
              <div>
                <span className="lbl">Starting sheet</span>
                <strong>{startName}</strong>
                {startDetail && <small>{startDetail}</small>}
              </div>
              {!locked && <button type="button" className="plan-link" onClick={() => setChoosing(true)}>Change</button>}
            </div>
          ) : (
            <div role="radiogroup" aria-label="Start from" className="plan-src-list">
              {thisLot.length ? <span className="lbl">This lot</span>
                : <p className="plan-note">{matching.length ? "First roast of this lot. Start from the roaster default for this size, or write your own steps on a blank sheet."
                  : rest.length ? "First roast of this lot. Write your own steps on a blank sheet, or start from another coffee or size below."
                    : "First roast of this lot. Write your own steps on a blank sheet."}</p>}
              {thisLot.map((s) => ("thisLot" in s ? roastButton(s) : startButton(s)))}
              {matching.length > 0 && <span className="lbl">{roaster.name} · {grams} g</span>}
              {matching.map(startButton)}
              {(thisLot.length > 0 || matching.length > 0) && <span className="lbl">Or</span>}
              {sourceButton("blank", start.kind === "BLANK", blank.label, "Write your own steps",
                () => guard(() => pick(blank), "Start from a blank sheet?", "Your steps and charge are cleared. Green weight, batch size, drop limit, goal and notes stay."))}
              {rest.length > 0 && <details className="plan-others" open={rest.some((s) => "thisLot" in s && start.kind === "ROAST" && start.roastId === s.roastId)}>
                <summary>Other coffees and sizes · {rest.length}</summary>
                <div className="plan-src-list">{rest.map((s) => ("thisLot" in s ? roastButton(s) : startButton(s)))}</div>
              </details>}
            </div>
          )}
          {sourceContext && (sourceContext.roasterId !== roasterId || sourceContext.grams !== grams) && !locked && (
            <div className="plan-callout">
              <span>The source was {sourceContext.grams} g{sourceContext.roasterId !== roasterId ? ` on ${roasters.find((r) => r.id === sourceContext.roasterId)?.name}` : ""}. Check the settings for {grams ?? "your"} g.</span>
              <button type="button" className="btn2" onClick={() => {
                const next = roasters.find((r) => r.id === sourceContext.roasterId);
                const act = () => { if (next) moveTo(next, sourceContext.grams); setSourceContext(null); };
                // Losing a slot or guides is said first. A batch change alone is what the button says.
                const loses = !!next && next.id !== roasterId && (slot !== "" || guidesOn(next).lost);
                if (!loses) return act();
                setConfirm({ title: `Move this plan to ${next.name}?`, body: [...moveLines(next, sourceContext.grams), "Steps, charge, drop limit, goal and notes stay."].join(" "),
                  yes: "Move plan", act });
              }}>Use source roaster and size</button>
            </div>
          )}
          {differentMachine && <p className="plan-error">This sheet comes from another roaster. Check its controls before you use it.</p>}
          {selectedRoast && !reviewedSheet(selectedRoast.evidence) &&
            <p className="plan-note">Some settings for {selectedRoast.number} are not known. Check the settings before you use them.</p>}
          <label className="plan-f plan-day"><span className="lbl">Roast day</span>
            <input className="in" value={dayText} disabled={locked} aria-invalid={invalid.includes("day") || undefined}
              onChange={(event) => { setDayText(event.target.value); setInvalid((l) => l.filter((f) => f !== "day")); }} /></label>
        </section>

        <section className="card plan-card" aria-labelledby="plan-setup">
          <div className="plan-hd"><h2 id="plan-setup">Roast setup</h2><span className="lbl">{roaster.name}</span></div>
          <div className="plan-setup">
            <label className="plan-f plan-big"><span className="lbl">Charge BT · °C</span>
              <input className="in" inputMode="decimal" value={charge} disabled={locked} aria-invalid={invalid.includes("charge") || undefined}
                onChange={(event) => { setCharge(event.target.value); setInvalid((l) => l.filter((f) => f !== "charge")); }} /></label>
            <label className="plan-f plan-big plan-limit"><span className="lbl">Drop limit · °C</span>
              <input className="in" inputMode="decimal" placeholder="None" value={limit} disabled={locked}
                aria-invalid={invalid.includes("limit") || undefined}
                onChange={(event) => { setLimit(event.target.value); setInvalid((l) => l.filter((f) => f !== "limit")); }} /></label>
            <label className="plan-f"><span className="lbl">Green weight · g</span>
              <input className="in" inputMode="decimal" value={weight} disabled={locked} aria-invalid={invalid.includes("grams") || undefined}
                onChange={(event) => {
                  setWeight(event.target.value);
                  const value = Number(event.target.value);
                  setGrams(event.target.value.trim() !== "" && value > 0 ? value : null);
                  setInvalid((l) => l.filter((f) => f !== "grams"));
                }} /></label>
            <label className="plan-f"><span className="lbl">Batch size</span>
              <select className="in" value={slot} disabled={locked} onChange={(event) => {
                setSlot(event.target.value);
                const size = roaster.sizes.find((s) => s.slotId === event.target.value);
                // Only an empty batch takes the slot's weight. A typed batch stays as typed.
                if (size && grams === null) { setGrams(size.grams); setWeight(String(size.grams)); }
              }}>
                <option value="">No batch size</option>
                {slot && !selectedSlot && <option value={slot}>Size removed · pick again</option>}
                {roaster.sizes.filter((s) => s.slotId).map((s) => <option key={s.slotId} value={s.slotId}>{s.grams} g</option>)}
              </select></label>
          </div>
          {selectedSlot && grams !== null && selectedSlot.grams !== grams && (
            <div className="plan-callout">
              <span>Planning {grams} g in the {selectedSlot.grams} g size.</span>
              {!locked && <button type="button" className="btn2" onClick={() => { setGrams(selectedSlot.grams); setWeight(String(selectedSlot.grams)); }}>Use {selectedSlot.grams} g</button>}
            </div>
          )}
          <details className="plan-more">
            <summary>Goal and notes <span className="plan-sum">
              {[objectiveKey ? (label || "New goal") : "", experimental ? "Test roast" : "", notes.trim() ? "Notes" : ""].filter(Boolean).join(" · ") || "Optional"}
            </span></summary>
            <div className="plan-setup">
              <label className="plan-f"><span className="lbl">Goal</span>
                <select className="in" value={objectiveKey} disabled={locked} onChange={(event) => {
                  setObjectiveKey(event.target.value); setLabel(objectives.get(event.target.value) ?? "");
                }}>
                  <option value="">No goal</option>
                  {Array.from(objectives, ([key, title]) => <option key={key} value={key}>{title}</option>)}
                  <option value={newKey}>New goal</option>
                </select></label>
              {objectiveKey && <label className="plan-f"><span className="lbl">Goal name</span>
                <input className="in" value={label} placeholder="e.g. Light filter" disabled={locked} onChange={(event) => setLabel(event.target.value)} /></label>}
            </div>
            <p className="plan-note">What this roast is for. Roasts are only grouped with roasts that have the same goal.</p>
            <label className="plan-check"><input type="checkbox" checked={experimental} disabled={locked} onChange={(event) => setExperimental(event.target.checked)} /> Test roast</label>
            <p className="plan-note">Marks this plan as a test on the plan, sheet and roast.</p>
            <label className="plan-f"><span className="lbl">Sheet notes</span>
              <textarea className="in" rows={2} value={notes} disabled={locked} placeholder="Reminders for the phone and printed sheet"
                onChange={(event) => setNotes(event.target.value)} /></label>
          </details>
        </section>

        <TargetsCard text={targetText} setText={setTargetText} roasts={roasts} lotId={lot.id} roasterId={roasterId} slotId={slot || null} grams={grams} maxDropC={maxDropC} locked={locked} />

        {!byBt && <section className="card plan-card plan-wide" aria-labelledby="plan-chart">
          <div className="plan-hd">
            <h2 id="plan-chart">Planned settings</h2>
          </div>
          {guidesSelect}
          {guidesCustom}
          <p className="plan-note">
            Steps in order, evenly spaced, not by time. Tap a point to see or edit it.
            {checkpoints && !fits ? " Guides are off, as this sheet uses times from charge. Guides only work with BT steps." : ""}
          </p>
          <PlanChart controls={roaster.controls} rows={projection.rows} guides={projection.virtualIds} selected={selected} select={setSelected} roasterId={roaster.id} />
          {projection.rows.length === 0 && <p className="plan-note">The chart shows once the sheet has a step.</p>}
          {selectedRow && (() => {
            const index = projection.rows.indexOf(selectedRow);
            return (
              <div className="plan-inspect">
                <div><strong>{stepLabel(selectedRow)}</strong>
                  <span>{roaster.controls.map((c) => {
                    const value = heldSetting(projection.rows, index, c.id);
                    const own = selectedRow.settings[c.id] != null;
                    return `${c.name} ${value ?? "?"}${c.unit === "%" ? "%" : ""}${own || value === null ? "" : " held"}`;
                  }).join(" · ")}</span></div>
                <span className="plan-inspect-nav">
                  <button type="button" className="btn2" aria-label="Previous step" disabled={index <= 0}
                    onClick={() => setSelected(projection.rows[index - 1]!.id)}>‹</button>
                  <button type="button" className="btn2" aria-label="Next step" disabled={index >= projection.rows.length - 1}
                    onClick={() => setSelected(projection.rows[index + 1]!.id)}>›</button>
                  {!locked && <button type="button" className="plan-link" onClick={() => editRow(selectedRow)}>
                    {projection.virtualIds.has(selectedRow.id) ? "Add step here" : "Edit step"}</button>}
                </span>
              </div>
            );
          })()}
        </section>}

        <section className="card plan-card plan-wide" aria-labelledby="plan-sheet">
          <div className="plan-hd">
            <h2 id="plan-sheet">Run sheet</h2>
            {diff && word && (diff.changes.length > 0 ? (
              <span className="plan-diff"><strong>{diff.changes.length}</strong> {diff.changes.length === 1 ? "change" : "changes"} from {word}
                {!locked && <button type="button" className="plan-link" onClick={() =>
                  setConfirm({ title: `Reset to ${word}?`, body: "Your step and charge edits are replaced with the starting sheet.", yes: "Reset",
                    act: () => { freshSheet(); setRows(start.rows); setCharge(chargeText(start.chargeC)); } })}>Reset</button>}</span>
            ) : <span className="plan-diff plan-quiet">Same as {word}</span>)}
          </div>
          {diff && word && diff.changes.length > 0 && (
            <details className="plan-changes"><summary>See changes</summary>
              <ul>{changeLines(diff.changes, columns, word).map((line, i) => <li key={i}>{line}</li>)}</ul></details>
          )}
          {!locked && (
            <div className="plan-tools">
              <button type="button" className="btn" onClick={() => addStep()}>+ Add step</button>
              {rows.length > 0 && <button type="button" className="btn2 plan-mint" onClick={() => turn ? setStepTarget({ row: turn }) : addStep("TP")}>
                {turn ? "Edit turning point" : "+ Turning point"}</button>}
              {rows.length > 0 && <button type="button" className="btn2" onClick={() => drop ? setStepTarget({ row: drop }) : addStep("DROP")}>
                {drop ? "Edit drop" : "+ Drop"}</button>}
              {byBt && guidesSelect}
            </div>
          )}
          {byBt && guidesCustom}
          {byBt && <PlanBtChart rows={rows} sourceRows={start.kind === "BLANK" ? null : start.rows} sourceName={word} roast={sourceRoast} expected={expected}
            controls={roaster.controls} diffs={diff?.rows ?? []} selected={selected} compact={phone} />}
          {!locked && rows.some((r) => r.time.kind === "BT") && (
            <AdjustRange rows={rows} controls={roaster.controls} apply={(next) => { freshSheet(); setRows([...next]); setError(null); }} />
          )}
          {projection.virtualIds.size > 0 && (
            <div className="plan-bar">
              <div role="radiogroup" aria-label="Run sheet view" className="plan-seg">
                <button type="button" role="radio" aria-checked={!actionsOnly} onClick={() => setActionsOnly(false)}>Full grid</button>
                <button type="button" role="radio" aria-checked={actionsOnly} onClick={() => setActionsOnly(true)}>Actions only</button>
              </div>
              <span className="plan-note">{actionsOnly
                ? "Showing only the steps where you change a setting, plus events and Drop. Guides and steps that keep the same settings are hidden. Nothing is deleted."
                : "Dotted rows are guides. They keep the settings above until you type one."}</span>
            </div>
          )}
          {rows.length === 0 ? (
            <div className="plan-empty">
              <p className="plan-empty-title">No steps yet</p>
              <p>Begin with the settings you charge with, for each control on {roaster.name}. Then add a step for each change you plan, at a bean temperature or a time. A blank setting keeps the one above.</p>
              {!locked && <button type="button" className="btn" onClick={() => setStepTarget({ row: null, kind: "CHARGE" })}>Add charge settings</button>}
            </div>
          ) : (<>
            {!phone && <p className="plan-note">Type a step's BT to move it; ✎ opens its stage and targets. Hover a step for its × and the + before it. TP is the turning point. FC+ counts from first crack. Grey values are kept from the step before.</p>}
            <PlanSteps key={sheetKey} projection={projection} controls={roaster.controls} roasterId={roaster.id} probe={probe} diffs={diff?.rows} hidden={hidden}
              upper={maxDropC ?? sourceRoast?.dropTempC ?? null} notify={setStepMsg}
              expected={byBt ? expected : undefined} reached={reached} from={sourceRoast?.number ?? null} setExpected={locked ? undefined : setExpected}
              selected={selected} select={setSelected} drafts={drafts} draft={draftCell}
              edit={locked ? undefined : editRow} change={locked ? undefined : (next) => { setRows(next); setError(null); }} />
            {stepMsg && <p role="alert" className="plan-error">{stepMsg}</p>}
            {phone && <p className="plan-note">Grey values are kept from the step before. Pinch the chart to zoom in on BT, and drag it sideways to move. Tap a step to add one before or after it, open its stage and targets (✎), or remove it. TP is the turning point; FC+ counts from first crack.</p>}
          </>)}
          {projection.notices.length > 0 && <ul className="plan-notices">{projection.notices.map((line, i) => <li key={i}>{line}</li>)}</ul>}
          {preFC.size > 0 && <p className="plan-strip">Steps marked Before FC only apply until first crack. If it comes early, skip those and go to the FC steps. Rising BT steps after FC and the Drop step still apply.</p>}
          {maxDropC !== null && <p className="plan-strip"><strong>Drop limit · {maxDropC} °C.</strong> Drop by this bean temperature even if a step says later.</p>}
          {rows.length > 0 && !drop && <p className="plan-note">No Drop step yet. Add one to say when to drop by FC+ time, Rising BT or time from charge.</p>}
          {typed && (
            <div className="plan-status" aria-live="polite">
              <strong>{validation.status === "Executable" && (checks.length > 0 || badRows.size > 0) ? STATUS["Needs review"] : STATUS[validation.status] ?? validation.status}</strong>
              {" · "}{roaster.btProbe ? `BT probe ${roaster.btProbe}` : "BT probe name not set on the Roasters page"}
              {[...validation.errors, ...validation.review, ...checks].map((line, i) => <div key={i} className={validation.errors.includes(line) ? "plan-error" : "plan-note"}>{line}</div>)}
            </div>
          )}
          {stale && !locked && <label className="plan-check"><input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} />
            I checked this sheet against the changed roaster controls.</label>}
        </section>
      </div>
    </>
  );
}
