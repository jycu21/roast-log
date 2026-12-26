import { RoastCurve } from "../../../entities/roast-log/roast-curve";
import { useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import {
  GramsSchema,
  type AsRoastedRow,
  type Lot,
  type ExecutionReview,
  type Plan,
  type RoastRecord,
  type RoastRecordFields,
  type RoastSummary,
  type Roaster,
  type RunSheetRow,
  type SheetSourceKind,
  attachmentContentPath,
} from "../../../shared/api/contracts";
import { uploadable } from "../../../shared/lib/photo";
import { PhotoStrip, type StripPhoto } from "../../../shared/ui/poster/photo-strip";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { LoadFailed, PageBand, errorStyle } from "../../../shared/ui/poster/page";
import { DeleteRoast } from "../../../shared/ui/poster/delete-roast";
import { changedInstructions, conflictsWithSheet } from "../../../entities/run-sheet/execution";
import { checkClocks, typedTime } from "../../../entities/run-sheet/typed-time";
import { PHONE, useMediaQuery } from "../../../shared/ui/use-media-query";
import { RunSheetTable, blankRow, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { addedLine, diffRunSheet, formatClock, milestoneOffsetLine } from "../../../entities/run-sheet/run-sheet";
import { dtrFraction, weightLossFraction } from "../../../entities/roast-log/maths";
import { formatDay, lossText, lotTitle, percentText, shortDay } from "../../../entities/roast-log/display";
import { parseCharge, sourceWord } from "../lib/plan";
import {
  asRoasted,
  clockInput,
  dropLine,
  parseClock,
  plannedMilestones,
  sessionForDraft,
} from "../lib/record";

import { TrialFields } from "./trial-fields";
import { earlySteps } from "../../../entities/run-sheet/trial";
import { Observations, ScheduleReview } from "./execution-review";

const photosOf = async (roastId: string): Promise<StripPhoto[]> =>
  (await api.review(roastId)).attachments
    .filter((a) => a.kind === "CURVE_SCREENSHOT")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((a) => ({ id: a.id, url: attachmentContentPath(a.id) }));

const load = (roastId: string) => async () => {
  const roast = await api.roastRecord(roastId);
  const [plan, lot, photos, drafts, finished] = await Promise.all([
    roast.planId === null ? null : api.plan(roast.planId),
    api.greenLot(roast.lotId),
    photosOf(roastId),
    api.draftRoasts(),
    // A failed optional lookup must not prevent recording or suggest the wrong previous batch.
    roast.draft && roast.evidence?.session === undefined ? api.roastRecords().catch(() => null) : null,
  ]);
  const session = finished ? sessionForDraft(roast, [...finished, ...drafts]) : roast.evidence?.session;
  return { roast, plan, lot, photos, drafts, session };
};

/** Finish a roast saved by quick record, or correct one recorded earlier. */
export const recordResource = (roastId: string) => ({
  key: `record:roast:${roastId}`,
  load: load(roastId),
}) satisfies ResourceSpec<unknown>;

/** `pending` means it was opened from Finish details: each save moves on to the next draft. */
export function RecordPage({ roastId, pending }: { roastId: string; pending: boolean }) {
  const spec = recordResource(roastId);
  const { resource, reload } = useResource(spec.load, spec.key);
  const { roasters, byId } = useCurrentRoaster();
  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state === "failed") return null;
  const roaster = byId(resource.data.roast.roasterId);
  if (roaster === undefined) return null;
  return <RecordEditor key={spec.key} {...resource.data} roaster={roaster} pending={pending} />;
}

interface Start {
  kind: SheetSourceKind;
  rows: RunSheetRow[];
}

const text = (value: number | null) => (value === null ? "" : String(value));

const milestoneInput: CSSProperties = { fontSize: 30, height: 60, fontWeight: 500 };
const cardTitle: CSSProperties = { margin: 0, fontSize: 22, fontWeight: 500 };
const pairCard: CSSProperties = { flex: "1 1 240px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 };
const pairGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 12 };
/** One roast moment: its time on the left, its BT on the right. */
const momentRow: CSSProperties = { ...pairGrid, alignItems: "start" };

const keys = {
  roasted: "roastedGrams", charge: "chargeGrams", chargeC: "chargeC", dropTemp: "dropTempC",
  dryEnd: "dryEndSeconds", firstCrack: "firstCrackSeconds", drop: "dropSeconds",
  bean: "bean", ground: "ground", dryBT: "dryEndTempC", fcBT: "firstCrackTempC",
  tp: "turningPointSeconds", tpBT: "turningPointTempC",
} as const;
type Field = keyof typeof keys;
const labels: Record<Field, string> = {
  roasted: "Roasted weight", charge: "Green weight", chargeC: "Actual charge BT", dropTemp: "Drop BT",
  dryEnd: "Dry end time", firstCrack: "First crack time", drop: "Drop time", bean: "Whole bean", ground: "Ground",
  dryBT: "Dry end BT", fcBT: "First crack BT", tp: "Turning point time", tpBT: "Turning point BT",
};

function RecordEditor({
  roast,
  plan,
  lot,
  photos: firstPhotos,
  drafts,
  session,
  roaster,
  pending,
}: {
  roast: RoastRecord;
  plan: Plan | null;
  lot: Lot;
  photos: readonly StripPhoto[];
  drafts: readonly RoastSummary[];
  session: ExecutionReview["session"];
  roaster: Roaster;
  pending: boolean;
}) {
  const navigate = useNavigate();
  const editor = useRef<HTMLDivElement>(null);
  const grams = roast.chargeGrams;
  const start: Start = { kind: roast.sourceKind ?? "BLANK", rows: roast.sourceRows };
  const [rows, setRows] = useState<AsRoastedRow[]>(roast.rows);
  const [review, setReview] = useState<ExecutionReview>(() => ({
    mode: roast.evidence?.mode ?? "UNKNOWN", states: roast.evidence?.states ?? {},
    observations: roast.evidence?.observations ?? [], sourceRefs: roast.evidence?.sourceRefs,
    session, completeManualSheet: roast.evidence?.completeManualSheet,
    method: roast.evidence?.method, program: roast.evidence?.program,
  }));
  const [remaining, setRemaining] = useState(review.mode === "CHANGED");
  const [weightConfirmed, setWeightConfirmed] = useState(false);
  const [notWeighed, setNotWeighed] = useState(roast.weightNotTaken === true);
  const [skipCupping, setSkipCupping] = useState(roast.skipCupping === true);
  const attempt = useRef<{ input: string; id: string } | null>(null);
  const linked = plan?.revision ?? null;
  const template = asRoasted(start.rows);
  const differs = rows.length > 0 && changedInstructions(start.rows, rows);
  const exceptions = conflictsWithSheet(start.rows, review.observations);
  const changing = review.mode === "CHANGED";
  const editable = !plan || changing || differs;
  const phone = useMediaQuery(PHONE);
  const [values, setValues] = useState<Record<Field, string>>(() => ({
    roasted: text(roast.roastedGrams),
    dropTemp: text(roast.dropTempC),
    dryEnd: clockInput(roast.dryEndSeconds),
    firstCrack: clockInput(roast.firstCrackSeconds),
    drop: clockInput(roast.dropSeconds),
    charge: text(grams),
    chargeC: text(roast.chargeC), dryBT: text(roast.dryEndTempC ?? null), fcBT: text(roast.firstCrackTempC ?? null),
    tp: clockInput(roast.turningPointSeconds ?? null), tpBT: text(roast.turningPointTempC ?? null),
    bean: text(roast.colour.bean),
    ground: text(roast.colour.ground),
  }));
  const [notes, setNotes] = useState(roast.notes);
  const [invalid, setInvalid] = useState<readonly Field[]>([]);
  const [photos, setPhotos] = useState<readonly StripPhoto[]>(firstPhotos);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const controls = roast.sheet?.machine?.controls ?? roaster.controls;
  const columns = columnsOf(controls);
  const clock = (field: Field) => parseClock(values[field]) ?? null;
  const number_ = (field: Field) => parseCharge(values[field]) ?? null;
  const milestones = { dryEndSeconds: clock("dryEnd"), firstCrackSeconds: clock("firstCrack"), dropSeconds: clock("drop") };
  const skipped = earlySteps(start.rows, review.states.firstCrackTempC === "CONFIRMED" ? number_("fcBT") : null);
  const planned = plan === null ? null : plannedMilestones(start.rows, milestones.firstCrackSeconds);
  const inherited = plan && !differs && roast.evidence?.mode === "FOLLOWED" && review.mode !== "FOLLOWED";
  const shown = plan && !rows.length ? template : rows;
  const word = sourceWord(start.kind);
  const diff = word === null ? null : diffRunSheet(start.rows, shown, columns, { firstCrackSeconds: milestones.firstCrackSeconds });
  const development = milestones.firstCrackSeconds !== null && milestones.dropSeconds !== null && milestones.dropSeconds > milestones.firstCrackSeconds
    ? milestones.dropSeconds - milestones.firstCrackSeconds : null;

  const set = (field: Field, value: string) => {
    if (field === "charge") setWeightConfirmed(false);
    setReview(r => {
      const key = keys[field];
      const sourceRefs = { ...r.sourceRefs };
      delete sourceRefs[key];
      return { ...r, sourceRefs: r.sourceRefs ? sourceRefs : undefined,
        states: { ...r.states, [key]: !value.trim() ? "UNKNOWN" : r.states[key] === "ESTIMATED" ? "ESTIMATED" : "CONFIRMED" } };
    });
    setValues((current) => ({ ...current, [field]: value }));
    setInvalid((list) => list.filter((f) => f !== field));
  };

  /** After a save from Finish details, the next draft in roast order; else back to the list. */
  const moveOn = (finished: boolean, savedId: string) => {
    if (pending) {
      const next = drafts.filter((d) => d.id !== roast.id && d.roastedAt >= roast.roastedAt)
        .sort((a, b) => a.roastedAt.localeCompare(b.roastedAt))[0];
      if (next !== undefined) return void navigate({ to: "/roasts/$roastId/record", params: { roastId: next.id }, search: { pending: true } });
      return void navigate({ to: "/pending" });
    }
    if (finished) return void navigate({ to: "/roasts/$roastId", params: { roastId: savedId } });
    return void navigate({ to: roast.draft ? "/pending" : "/" });
  };

  const addPhotos = async (files: File[]) => {
    setAdding(true);
    try {
      for (const file of files) await api.attach(roast.id, await uploadable(file), { kind: "CURVE_SCREENSHOT" });
      setPhotos(await photosOf(roast.id));
      setError(null);
    } catch {
      setError("Photo didn't upload. Try again.");
    } finally {
      setAdding(false);
    }
  };

  const save = async (finishLater: boolean) => {
    if (!checkClocks(editor.current)) return setError("Use m:ss for times, for example 4:05.");
    const weight = (field: Field) => {
      const value = parseCharge(values[field]);
      return value === undefined || (value !== null && !GramsSchema.safeParse(value).success) ? undefined : value;
    };
    const read = {
      chargeC: parseCharge(values.chargeC), dryBT: parseCharge(values.dryBT), fcBT: parseCharge(values.fcBT),
      tp: parseClock(values.tp), tpBT: parseCharge(values.tpBT),
      roasted: weight("roasted"), dropTemp: parseCharge(values.dropTemp), dryEnd: parseClock(values.dryEnd),
      firstCrack: parseClock(values.firstCrack), drop: parseClock(values.drop), charge: weight("charge"),
      bean: parseCharge(values.bean), ground: parseCharge(values.ground),
    } satisfies Record<Field, number | null | undefined>;
    const bad = (Object.keys(read) as Field[]).filter((field) => read[field] === undefined);
    if (bad.length > 0) {
      setInvalid(bad);
      return setError(`Check ${bad.map(k => k === "chargeC" ? "Actual charge" : labels[k]).join(", ")}.`);
    }
    for (const [i, reading] of review.observations.entries()) {
      if (reading.value == null && reading.btC == null && reading.seconds == null)
        return setError(`Reading ${i + 1} is empty. Add a setting, BT or time, or remove the reading.`);
      if (reading.value != null && !reading.controlId)
        return setError(`Pick a control for Reading ${i + 1} under Extra readings.`);
    }
    const noWeight = read.roasted == null;
    if (noWeight && !notWeighed && !finishLater) return setError("Enter the roasted weight, or tick No roasted weight taken.");
    const mode = changing && !remaining ? "PARTIAL" : review.mode;
    const sentRows = inherited ? [] : rows;
    // "Every setting I used" belongs to a sheet typed in by hand; a roast run from a plan may carry it from an import, and sending it back is refused.
    const reviewToSave = { ...review, mode, completeManualSheet: !plan && mode === "PARTIAL" && sentRows.length > 0 ? review.completeManualSheet : undefined };
    const fields: RoastRecordFields = {
      weightNotTaken: noWeight && notWeighed,
      skipCupping,
      roastedGrams: read.roasted ?? null, dropTempC: read.dropTemp ?? null, dryEndSeconds: read.dryEnd ?? null,
      firstCrackSeconds: read.firstCrack ?? null, dropSeconds: read.drop ?? null, chargeGrams: read.charge ?? null,
      chargeC: read.chargeC ?? null, dryEndTempC: read.dryBT ?? null, firstCrackTempC: read.fcBT ?? null,
      turningPointSeconds: read.tp ?? null, turningPointTempC: read.tpBT ?? null,
      review: reviewToSave,
      revision: roast.revision, confirmWeightDifference: weightConfirmed,
      colour: { bean: read.bean ?? null, ground: read.ground ?? null },
      sourceKind: start.kind, sourceRows: start.rows, rows: sentRows, notes,
    };
    setSaving(true);
    try {
      const input = JSON.stringify([fields, finishLater]);
      if (attempt.current?.input !== input) attempt.current = { input, id: crypto.randomUUID() };
      const saved = await api.saveRoastRecord(roast.id, { ...fields, requestId: attempt.current.id, finish: !finishLater });
      moveOn(!finishLater, saved.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  };

  /** Typed numbers count as exact. The tick marks one as a guess, which comparisons leave out. */
  const rough = (name: Field) => values[name].trim() === "" ? null : (
    <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
      <input type="checkbox" aria-label={`${labels[name]} is a rough guess`} checked={review.states[keys[name]] === "ESTIMATED"}
        onChange={e => setReview(r => ({ ...r, states: { ...r.states, [keys[name]]: e.target.checked ? "ESTIMATED" : "CONFIRMED" } }))} />
      Rough
      {unmarked(name) && <span style={{ color: "var(--muted)" }}>· not checked</span>}
    </label>
  );
  const unmarked = (name: Field) => values[name].trim() !== "" &&
    ["UNKNOWN", "COPIED"].includes(review.states[keys[name]] ?? "UNKNOWN");
  const unchecked = (Object.keys(keys) as Field[]).filter(unmarked);

  const field = (name: Field, label: string, style?: CSSProperties) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="lbl">{label}</span>
        <input className="in" inputMode="decimal" value={values[name]} aria-invalid={invalid.includes(name) || undefined}
          onChange={(event) => set(name, event.target.value)}
          style={{ ...style, ...(invalid.includes(name) ? { borderColor: "var(--error)" } : {}) }} />
      </label>
      {rough(name)}
    </div>
  );

  const milestone = (name: Field, label: string, note: string | null) => (
    <div style={{ borderTop: "1px solid var(--ink-text)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 500 }}>{label}</span>
        <input className="in" inputMode="numeric" autoComplete="off" placeholder="m:ss" value={values[name]} aria-invalid={invalid.includes(name) || undefined}
          onChange={(event) => set(name, typedTime(event))}
          style={{ ...milestoneInput, ...(phone ? { fontSize: 22, height: 50, padding: "0 10px" } : {}), ...(invalid.includes(name) ? { borderColor: "var(--error)" } : {}) }} />
      </label>
      {rough(name)}
      {note && <span style={{ fontSize: 13, color: "#2E3430" }}>{note}</span>}
    </div>
  );

  const loss = weightLossFraction(number_("charge"), number_("roasted"));

  /** A moment's BT, sized and labelled like the time box beside it. */
  const momentBT = (name: Field, label: string) => (
    <div style={{ borderTop: "1px solid var(--ink-text)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 500 }}>{label}</span>
        <input className="in" inputMode="decimal" value={values[name]} aria-invalid={invalid.includes(name) || undefined}
          onChange={(event) => set(name, event.target.value)}
          style={{ ...milestoneInput, ...(phone ? { fontSize: 22, height: 50, padding: "0 10px" } : {}), ...(invalid.includes(name) ? { borderColor: "var(--error)" } : {}) }} />
      </label>
      {rough(name)}
    </div>
  );

  const offset = (actual: number | null, expected: number | null | undefined) =>
    actual === null || expected === null || expected === undefined ? null : milestoneOffsetLine(actual, expected);

  return (
    <div ref={editor} style={{ display: "contents" }}>
      <PageBand
        above={
          roast.draft
            ? <Link to="/pending" className="lbl">Roasts to finish / {lotTitle(lot)}{plan === null ? "" : ` · plan for ${shortDay(plan.plannedFor ?? plan.updatedAt)}`} /</Link>
            : <Link to="/roasts/$roastId" params={{ roastId: roast.id }} className="lbl">{lotTitle(lot)} / {roast.number} /</Link>
        }
        title={roast.number}
        below={[roaster.name, grams === null ? null : `${grams} g`, formatDay(roast.roastDate)].filter(Boolean).join(" · ")}
        actions={<button type="button" className="btn" disabled={saving} onClick={() => void save(false)}>Save roast</button>}
      />
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}

      {roast.sheet && <small>{roast.sheet.objective?.label ?? "No goal"} · {roast.sheet.nominalGrams == null
        ? "No batch size" : `${roast.sheet.nominalGrams} g batch size`}{roast.sheet.experimental ? " · Test roast" : ""}</small>}
      {plan && number_("charge") !== plan.grams && (roast.evidence?.weightReview || number_("charge") !== grams) &&
        <label><input type="checkbox" checked={weightConfirmed} onChange={e => setWeightConfirmed(e.target.checked)} />
          {number_("charge") == null ? "Check the green weight." : `You charged ${number_("charge")} g, but the plan is for ${plan.grams} g.`} Tick to keep this roast on the plan. Leave unticked to look at it later.</label>}
      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <aside style={{ flex: "2 1 400px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ background: "var(--card)", padding: 14, display: "flex", flexDirection: "column", gap: 14 }}>
            <RoastCurve roast={roast} allowPhotos>
              <PhotoStrip photos={photos} onAdd={(files) => void addPhotos(files)} adding={adding} />
            </RoastCurve>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "4px 6px 6px" }}>
              <button type="button" className="btn2" disabled={saving} style={{ width: "100%", boxSizing: "border-box" }} onClick={() => void save(true)}>
                Save &amp; finish later
              </button>
            </div>
          </div>
        </aside>
        <div style={{ flex: "3 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          {unchecked.length > 0 && <div style={{ background: "var(--lime)", padding: "12px 16px", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
            <span style={{ flex: "1 1 240px", fontSize: 14 }}>
              {unchecked.length} {unchecked.length === 1 ? "number isn't" : "numbers aren't"} checked, so comparisons leave {unchecked.length === 1 ? "it" : "them"} out.
            </span>
            <button type="button" className="btn2" onClick={() => setReview(r => ({ ...r,
              states: { ...r.states, ...Object.fromEntries(unchecked.map(k => [keys[k], "CONFIRMED" as const])) } }))}>
              Mark {unchecked.length === 1 ? "it" : "them"} exact
            </button>
          </div>}
          <section aria-labelledby="moments-title" style={{ background: "var(--lime-soft)", padding: "20px 24px 22px", display: "flex", flexDirection: "column", gap: 16 }}>
            <h2 id="moments-title" style={cardTitle}>Roast milestones</h2>
            {roast.dryEndConflict && <small role="alert">Dry end does not match an older marker on this roast. Check the recorded time.</small>}
            {plan && <small>Target · {[
              plan.chargeC === null ? null : `Charge BT ${plan.chargeC} °C`,
              planned?.dryEndSeconds == null ? null : `Dry end ${formatClock(planned.dryEndSeconds)}`,
              planned?.firstCrackSeconds == null ? null : `First crack ${formatClock(planned.firstCrackSeconds)}`,
              planned?.dropSeconds == null ? null : `Drop ${formatClock(planned.dropSeconds)}`,
            ].filter(Boolean).join(" · ") || "No milestones"}</small>}
            <div style={momentRow}>
              <div style={{ borderTop: "1px solid var(--ink-text)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>Charge</span>
                <span style={{ ...milestoneInput, display: "flex", alignItems: "center", ...(phone ? { fontSize: 22, height: 50 } : {}) }}>0:00</span>
              </div>
              {momentBT("chargeC", "Actual charge BT · °C")}
            </div>
            <div style={momentRow}>{milestone("tp", "Turning point time", null)}{momentBT("tpBT", "Turning point BT · °C")}</div>
            <small>The time and BT when the beans stopped cooling. This helps check the times you enter under Time at each BT.</small>
            <div style={momentRow}>
              {milestone("dryEnd", "Dry end", offset(milestones.dryEndSeconds, planned?.dryEndSeconds))}
              {momentBT("dryBT", "Dry end BT · °C")}
            </div>
            <div style={momentRow}>
              {milestone("firstCrack", "First crack", offset(milestones.firstCrackSeconds, planned?.firstCrackSeconds))}
              {momentBT("fcBT", "First crack BT · °C")}
            </div>
            <div style={momentRow}>
              {milestone("drop", "Drop", dropLine(milestones.dropSeconds, milestones.firstCrackSeconds, planned?.dropSeconds ?? null))}
              {momentBT("dropTemp", "Drop BT · °C")}
            </div>
            <div style={{ display: "flex", gap: 28, flexWrap: "wrap", borderTop: "1px solid rgba(23,22,15,.25)", paddingTop: 12 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>Development</span>
                <span style={{ fontSize: 24, fontWeight: 500 }}>{development === null ? "—" : formatClock(development)}</span>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>DTR</span>
                <span style={{ fontSize: 24, fontWeight: 500 }}>{percentText(dtrFraction(milestones.firstCrackSeconds, milestones.dropSeconds), 2)}</span>
              </div>
            </div>
          </section>
          {skipped.length > 0 && <p role="alert">First crack came at or before {skipped.length} pre-FC {skipped.length === 1 ? "step" : "steps"}. Check what you actually did and record any skipped changes. The saved plan stays intact.</p>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
            <section aria-labelledby="weights-title" className="card" style={{ ...pairCard, flex: "1 1 100%" }}>
              <h2 id="weights-title" style={cardTitle}>Weights</h2>
              <div style={{ ...pairGrid, gridTemplateColumns: phone ? pairGrid.gridTemplateColumns : "repeat(3,minmax(0,1fr))" }}>
                {field("charge", "Green weight · g")}
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {field("roasted", "Roasted weight · g")}
                  {values.roasted.trim() === "" && <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                    <input type="checkbox" checked={notWeighed} onChange={e => setNotWeighed(e.target.checked)} /> No roasted weight taken
                  </label>}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span className="lbl">Weight loss</span>
                  <span style={{ height: 44, display: "flex", alignItems: "center", fontSize: 22, fontWeight: 500 }}>
                    {values.roasted.trim() === "" ? "Not weighed" : [
                      loss !== null && (review.states.roastedGrams === "ESTIMATED" || review.states.chargeGrams === "ESTIMATED") ? "≈ " : "",
                      lossText(loss)].join("")}
                  </span>
                </div>
              </div>
            </section>
            <div className="card" style={pairCard}>
              <h2 style={cardTitle}>Agtron</h2>
              <div style={pairGrid}>
                {field("bean", "Whole bean")}
                {field("ground", "Ground")}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <section aria-labelledby="how-title" className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h2 id="how-title" style={cardTitle}>How you roasted it</h2>
          <ScheduleReview plain mode={review.mode} revision={linked} name={roast.planName ?? null} conflict={differs || exceptions}
            choose={mode => {
              if (mode === review.mode) return;
              setReview(r => ({ ...r, mode, completeManualSheet: false }));
              setRemaining(false);
            }} />
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>{plan && !differs ? "Plan steps" : "Steps you used"}</h3>
            {plan && <small>Step times are from the plan. Put the actual times in Roast milestones.</small>}
            {rows.length > 0 && review.mode === "UNKNOWN" && <small>Settings not known</small>}
          </div>
          <RunSheetTable
            manual={!!plan?.sheet} probe={roast.sheet?.machine?.btProbe ?? roaster.btProbe}
            columns={columns}
            rows={shown}
            onChange={editable ? next => {
              if (!next.length && plan) return setError("Keep at least one step, or add the settings you know under Extra readings.");
              setRows(next);
              setRemaining(false);
              setReview(r => ({ ...r, mode: changing ? "CHANGED" : "PARTIAL", completeManualSheet: false }));
            } : undefined}
            diffs={diff?.rows}
            newRow={(time) => ({ ...blankRow(columns, time), why: "" })}
            variant="plain"
            catalogue
            watchFor={false}
            timeWidth={116}
            stageWidth={130}
            settingWidth={104}
            stageNote={(row) =>
              word !== null && diff?.rows.find((d) => d.row.id === row.id)?.status === "ADDED"
                ? <span className="lbl">{addedLine(word)}</span>
                : null}
          />
          {plan && changing && !differs && <small>Change the steps above to what you did, or add a setting change under Extra readings.</small>}
          <h3 style={{ margin: 0, fontSize: 16 }}>Extra readings</h3>
          <small>Add a setting you changed, or a BT you saw at a certain time. Helps compare what you did with the plan.</small>
          <Observations review={review} change={next => {
            // Independent BT times and their sources do not change execution attestation.
            const interventions = (e: ExecutionReview) => e.observations.filter(o =>
              o.stepId != null || o.controlId != null || o.value != null);
            const before = interventions(review), after = interventions(next);
            if (before.length === after.length && before.every((o, i) => o === after[i])) return setReview(next);
            setRemaining(false);
            setReview({ ...next, mode: next.mode === "FOLLOWED" ? "PARTIAL" : next.mode });
          }} controls={controls} steps={start.rows} />
          {changing && <label><input type="checkbox" checked={remaining} onChange={e => setRemaining(e.target.checked)} />
            Every other step went as planned. Leave unticked if you aren't sure.</label>}
          {!plan && review.mode === "PARTIAL" && rows.length > 0 &&
            <label><input type="checkbox" checked={!!review.completeManualSheet}
              onChange={e => setReview({ ...review, completeManualSheet: e.target.checked })} /> This sheet has every setting I used</label>}
          <details>
            <summary>By hand or saved program · optional</summary>
            <label>How you roasted
              <select className="in" value={review.method ?? ""} onChange={e =>
                setReview({ ...review, method: (e.target.value || undefined) as ExecutionReview["method"] })}>
                <option value="">Not sure</option><option value="MANUAL">By hand</option><option value="PROGRAM">Saved program on the roaster</option>
              </select>
            </label>
            {review.method === "PROGRAM" && <label>Program name
              <input className="in" value={review.program ?? ""} onChange={e => setReview({ ...review, program: e.target.value })} />
            </label>}
          </details>
        </section>
        <TrialFields review={review} change={setReview}
          suggested={roast.evidence?.session === undefined && !!session && review.session === session}
          turn={review.states.turningPointSeconds === "CONFIRMED" ? clock("tp") : null}
          drop={review.states.dropSeconds === "CONFIRMED" ? clock("drop") : null} />
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 22, fontWeight: 500 }}>Roast notes</span>
            <textarea className="in" value={notes} onChange={(event) => setNotes(event.target.value)} style={{ height: 110, padding: 12, resize: "vertical", lineHeight: 1.5 }} />
          </label>
          {roast.cupping === null ? (
            <label style={{ display: "flex", alignItems: "flex-start", gap: 10, paddingTop: 10, borderTop: "1px solid var(--line-soft)", cursor: "pointer" }}>
              <input type="checkbox" checked={skipCupping} onChange={(event) => setSkipCupping(event.target.checked)}
                style={{ width: 18, height: 18, marginTop: 2, accentColor: "var(--ink)" }} />
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>Skip cupping queue</span>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>Don't show this roast under “Not cupped yet” or on the cupping table. You can still cup it anytime from its page.</span>
              </span>
            </label>
          ) : null}
        </div>
        <DeleteRoast roast={roast} lotTitle={lotTitle(lot)} onDeleted={() => void navigate({ to: roast.draft ? "/pending" : "/" })} />
      </section>
    </div>
  );
}
