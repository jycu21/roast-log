import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import {
  GramsSchema,
  type AsRoastedRow,
  type Lot,
  type LotProfile,
  type Plan,
  type RoastRecord,
  type RoastRecordFields,
  type Roaster,
  type RunSheetRow,
  type SheetSourceKind,
} from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { LoadFailed, PageBand, errorStyle } from "../../../shared/ui/poster/page";
import { RunSheetTable, blankRow, columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { addedLine, diffRunSheet, formatClock, milestoneOffsetLine } from "../../../entities/run-sheet/run-sheet";
import { dtr, weightLoss } from "../../../entities/roast-log/maths";
import { formatDay, lotTitle, percentText, shortDay } from "../../../entities/roast-log/display";
import { parseCharge, planSources, sourceWord } from "../lib/plan";
import {
  asRoasted,
  clockInput,
  dropLine,
  milestoneOf,
  nextRoastNumber,
  parseClock,
  plannedMilestones,
  withMilestones,
} from "../lib/record";

export type RecordTarget = { kind: "plan"; planId: string } | { kind: "roast"; roastId: string };

const today = () => new Date().toISOString().slice(0, 10);

const load = (target: RecordTarget) => async () => {
  const roast = target.kind === "roast" ? await api.roastRecord(target.roastId) : null;
  const planId = target.kind === "plan" ? target.planId : roast?.planId ?? null;
  const plan = planId === null ? null : await api.plan(planId);
  const lotId = roast?.lotId ?? plan!.lotId;
  const [lot, profiles, roasts] = await Promise.all([api.greenLot(lotId), api.lotProfiles(lotId), roast ? [] : api.roastRecords()]);
  return { roast, plan, lot, profiles, number: roast?.number ?? nextRoastNumber(roasts) };
};

/** Record the roast from its plan, or finish one saved earlier. */
export const recordResource = (target: RecordTarget) => ({
  key: target.kind === "plan" ? `record:plan:${target.planId}` : `record:roast:${target.roastId}`,
  load: load(target),
}) satisfies ResourceSpec<unknown>;

export function RecordPage({ target }: { target: RecordTarget }) {
  const spec = recordResource(target);
  const { resource, reload } = useResource(spec.load, spec.key);
  const { roasters } = useCurrentRoaster();
  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state === "failed") return null;
  const { roast, plan } = resource.data;
  // A recorded plan is locked: its roast is where the recording now lives.
  if (roast === null && plan?.roastId) return <Navigate to="/roasts/$roastId/record" params={{ roastId: plan.roastId }} replace />;
  const roaster = roasters.data.find((r) => r.id === (roast?.roasterId ?? plan?.roasterId));
  if (roaster === undefined) return null;
  return <RecordEditor key={spec.key} {...resource.data} roaster={roaster} />;
}

interface Start {
  kind: SheetSourceKind;
  rows: RunSheetRow[];
}

const START_LABEL: Record<SheetSourceKind, string> = { PLAN: "The plan", PROFILE: "Lot profile", DEFAULT: "Machine default", BLANK: "Blank" };

const text = (value: number | null) => (value === null ? "" : String(value));

const bigInput: CSSProperties = { fontSize: 22, height: 52, fontWeight: 500 };
const milestoneInput: CSSProperties = { fontSize: 30, height: 60, fontWeight: 500 };
const cardTitle: CSSProperties = { margin: 0, fontSize: 22, fontWeight: 500 };

type Field = "roasted" | "dropTemp" | "dryEnd" | "firstCrack" | "drop" | "charge" | "bean" | "ground";

function RecordEditor({
  roast,
  plan,
  lot,
  profiles,
  number,
  roaster,
}: {
  roast: RoastRecord | null;
  plan: Plan | null;
  lot: Lot;
  profiles: readonly LotProfile[];
  number: string;
  roaster: Roaster;
}) {
  const navigate = useNavigate();
  const grams = roast?.chargeGrams ?? plan?.grams ?? null;
  const starts = useMemo<Start[]>(() => [
    ...(plan ? [{ kind: "PLAN" as const, rows: plan.rows }] : []),
    ...(grams === null ? [] : planSources(roaster, grams, profiles).map((s) => ({ kind: s.kind, rows: s.rows }))),
  ], [plan, grams, roaster, profiles]);
  const [start, setStart] = useState<Start>(() =>
    roast?.sourceKind ? { kind: roast.sourceKind, rows: roast.sourceRows } : starts[0]!,
  );
  const [rows, setRows] = useState<AsRoastedRow[]>(() => (roast && roast.sourceKind ? roast.rows : asRoasted(start.rows)));
  const [values, setValues] = useState<Record<Field, string>>(() => ({
    roasted: text(roast?.roastedGrams ?? null),
    dropTemp: text(roast?.dropTempC ?? null),
    dryEnd: clockInput(roast?.dryEndSeconds ?? null),
    firstCrack: clockInput(roast?.firstCrackSeconds ?? null),
    drop: clockInput(roast?.dropSeconds ?? null),
    charge: text(grams),
    bean: text(roast?.colour.bean ?? null),
    ground: text(roast?.colour.ground ?? null),
  }));
  const [notes, setNotes] = useState(roast?.notes ?? "");
  const [invalid, setInvalid] = useState<readonly Field[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const columns = columnsOf(roaster.controls);
  const clock = (field: Field) => parseClock(values[field]) ?? null;
  const number_ = (field: Field) => parseCharge(values[field]) ?? null;
  const milestones = { dryEndSeconds: clock("dryEnd"), firstCrackSeconds: clock("firstCrack"), dropSeconds: clock("drop") };
  const planned = plan === null ? null : plannedMilestones(plan.rows, milestones.firstCrackSeconds);
  const shown = withMilestones(rows, milestones);
  const word = sourceWord(start.kind);
  const diff = word === null ? null : diffRunSheet(withMilestones(start.rows, milestones), shown, columns, { firstCrackSeconds: milestones.firstCrackSeconds });
  const development = milestones.firstCrackSeconds !== null && milestones.dropSeconds !== null && milestones.dropSeconds > milestones.firstCrackSeconds
    ? milestones.dropSeconds - milestones.firstCrackSeconds : null;

  const set = (field: Field, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setInvalid((list) => list.filter((f) => f !== field));
  };

  const pickStart = (kind: SheetSourceKind) => {
    const next = starts.find((s) => s.kind === kind)!;
    setStart(next);
    setRows(asRoasted(next.rows));
  };

  const save = async (finishLater: boolean) => {
    const weight = (field: Field) => {
      const value = parseCharge(values[field]);
      return value === undefined || (value !== null && !GramsSchema.safeParse(value).success) ? undefined : value;
    };
    const read = {
      roasted: weight("roasted"), dropTemp: parseCharge(values.dropTemp), dryEnd: parseClock(values.dryEnd),
      firstCrack: parseClock(values.firstCrack), drop: parseClock(values.drop), charge: weight("charge"),
      bean: parseCharge(values.bean), ground: parseCharge(values.ground),
    } satisfies Record<Field, number | null | undefined>;
    const bad = (Object.keys(read) as Field[]).filter((field) => read[field] === undefined);
    if (bad.length > 0) return setInvalid(bad);
    const fields: RoastRecordFields = {
      roastedGrams: read.roasted ?? null, dropTempC: read.dropTemp ?? null, dryEndSeconds: read.dryEnd ?? null,
      firstCrackSeconds: read.firstCrack ?? null, dropSeconds: read.drop ?? null, chargeGrams: read.charge ?? null,
      chargeC: roast?.chargeC ?? plan?.chargeC ?? null, colour: { bean: read.bean ?? null, ground: read.ground ?? null },
      sourceKind: start.kind, sourceRows: start.rows, rows: shown, notes,
    };
    setSaving(true);
    try {
      const saved = roast === null
        ? await api.createRoastRecord({ ...fields, planId: plan?.id ?? null, lotId: lot.id, roasterId: roaster.id, roastDate: today() })
        : await api.saveRoastRecord(roast.id, fields);
      if (photo !== null) await api.attach(saved.id, photo, { kind: "CURVE_SCREENSHOT" });
      if (finishLater) void navigate({ to: "/" });
      else void navigate({ to: "/roasts/$roastId", params: { roastId: saved.id } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  };

  const field = (name: Field, label: string, style?: CSSProperties) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span className="lbl">{label}</span>
      <input className="in" inputMode="decimal" value={values[name]} aria-invalid={invalid.includes(name) || undefined}
        onChange={(event) => set(name, event.target.value)}
        style={{ ...style, ...(invalid.includes(name) ? { borderColor: "var(--error)" } : {}) }} />
    </label>
  );

  const milestone = (name: Field, label: string, note: string | null) => (
    <label style={{ borderTop: "1px solid var(--ink-text)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ fontSize: 14, fontWeight: 500 }}>{label}</span>
      <input className="in" value={values[name]} aria-invalid={invalid.includes(name) || undefined}
        onChange={(event) => set(name, event.target.value)}
        style={{ ...milestoneInput, ...(invalid.includes(name) ? { borderColor: "var(--error)" } : {}) }} />
      <span style={{ fontSize: 13, color: "#2E3430", minHeight: 18 }}>{note}</span>
    </label>
  );

  const offset = (actual: number | null, expected: number | null | undefined) =>
    actual === null || expected === null || expected === undefined ? null : milestoneOffsetLine(actual, expected);

  return (
    <>
      <PageBand
        above={
          plan === null
            ? <Link to="/green-lots/$lotId" params={{ lotId: lot.id }} className="lbl">{lotTitle(lot)} /</Link>
            : <Link to="/plans/$planId" params={{ planId: plan.id }} className="lbl">{lotTitle(lot)} / Plan for {shortDay(plan.plannedFor ?? plan.updatedAt)} /</Link>
        }
        title={number}
        below={[roaster.name, grams === null ? null : `${grams} g`, formatDay(roast?.roastDate ?? today())].filter(Boolean).join(" · ")}
        actions={
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
            <button type="button" className="btn" disabled={saving} onClick={() => void save(false)}>Save roast</button>
            {roast === null && plan !== null ? <span style={{ fontSize: 13, color: "var(--muted)" }}>Saving locks the plan.</span> : null}
          </div>
        }
      />
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}

      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <aside style={{ flex: "2 1 400px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ background: "var(--card)", padding: 14, display: "flex", flexDirection: "column", gap: 14 }}>
            <Photo file={photo} photoId={roast?.photoId ?? null} onPick={setPhoto} />
            <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "4px 6px 6px" }}>
              <h2 style={cardTitle}>At the drop</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 12 }}>
                {field("roasted", "Roasted weight · g", bigInput)}
                {field("dropTemp", "Drop temp · °C", bigInput)}
              </div>
              <button type="button" className="btn2" disabled={saving} style={{ width: "100%", boxSizing: "border-box" }} onClick={() => void save(true)}>
                Save &amp; finish later
              </button>
            </div>
          </div>
        </aside>
        <div style={{ flex: "3 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ background: "var(--lime-soft)", padding: "20px 24px 22px", display: "flex", flexDirection: "column", gap: 16 }}>
            <h2 style={cardTitle}>Milestones</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 20 }}>
              {milestone("dryEnd", "Dry end", offset(milestones.dryEndSeconds, planned?.dryEndSeconds))}
              {milestone("firstCrack", "First crack", offset(milestones.firstCrackSeconds, planned?.firstCrackSeconds))}
              {milestone("drop", "Drop", dropLine(milestones.dropSeconds, milestones.firstCrackSeconds, planned?.dropSeconds ?? null))}
            </div>
            <div style={{ display: "flex", gap: 28, flexWrap: "wrap", borderTop: "1px solid rgba(23,22,15,.25)", paddingTop: 12 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>Development</span>
                <span style={{ fontSize: 24, fontWeight: 500 }}>{development === null ? "—" : formatClock(development)}</span>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>DTR</span>
                <span style={{ fontSize: 24, fontWeight: 500 }}>{percentText(dtr(milestones.firstCrackSeconds, milestones.dropSeconds))}</span>
              </div>
            </div>
          </div>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={cardTitle}>Weigh and read</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 12 }}>
              {field("charge", "Charge · g")}
              {field("bean", "Agtron whole bean")}
              {field("ground", "Agtron ground")}
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl">Weight loss</span>
                <span style={{ height: 44, display: "flex", alignItems: "center", fontSize: 22, fontWeight: 500 }}>
                  {percentText(weightLoss(number_("charge"), number_("roasted")))}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <h2 style={cardTitle}>As-roasted run sheet</h2>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
              <span style={{ color: "var(--muted)" }}>Start from</span>
              <select className="in" style={{ width: "auto", height: 40 }} value={start.kind} onChange={(event) => pickStart(event.target.value as SheetSourceKind)}>
                {starts.map((s) => <option key={s.kind} value={s.kind}>{START_LABEL[s.kind]}</option>)}
              </select>
            </label>
          </div>
          <RunSheetTable
            columns={columns}
            rows={shown}
            onChange={setRows}
            diffs={diff?.rows}
            variant="plain"
            catalogue
            watchFor={false}
            timeWidth={92}
            stageWidth={130}
            settingWidth={104}
            timeNote={(row) => (milestoneOf(row) === null ? null : <span className="lbl" style={{ fontSize: 9 }}>milestone</span>)}
            stageNote={(row) =>
              word !== null && diff?.rows.find((d) => d.row.id === row.id)?.status === "ADDED"
                ? <span className="lbl">{addedLine(word)}</span>
                : null}
            extra={{
              header: "Why",
              cell: (row, _index, update) => (
                <input className="in" style={{ height: 36 }} aria-label="Why" value={row.why} onChange={(event) => update({ why: event.target.value })} />
              ),
            }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <button type="button" className="btn2" style={{ height: 44 }}
              onClick={() => setRows((list) => [...list, { ...blankRow(columns, list.at(-1)?.time ?? { kind: "CLOCK", seconds: 0 }), why: "" }])}>
              Add step
            </button>
            <span style={{ fontSize: 13, color: "var(--muted)" }}>Leave blank to hold the previous setting.</span>
          </div>
        </div>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 22, fontWeight: 500 }}>Roast notes</span>
            <textarea className="in" value={notes} onChange={(event) => setNotes(event.target.value)} style={{ height: 110, padding: 12, resize: "vertical", lineHeight: 1.5 }} />
          </label>
        </div>
      </section>
    </>
  );
}

function Photo({ file, photoId, onPick }: { file: File | null; photoId: string | null; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (file === null || typeof URL.createObjectURL !== "function") return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const src = preview ?? (photoId === null ? null : `/api/attachments/${encodeURIComponent(photoId)}/content`);
  const choose = () => input.current?.click();

  return (
    <div style={{ position: "relative" }}>
      <input ref={input} type="file" accept="image/*" hidden aria-label="Photo of the Kaleido screen at drop"
        onChange={(event) => { const picked = event.target.files?.[0]; if (picked) onPick(picked); }} />
      {src === null && file === null ? (
        <button type="button" onClick={choose}
          style={{ width: "100%", aspectRatio: "4 / 3", border: "1.5px dashed #9A978D", background: "var(--line-soft)", color: "var(--muted)", fontSize: 14, cursor: "pointer" }}>
          Photo of the Kaleido screen at drop
        </button>
      ) : (
        <>
          {src === null ? <div style={{ width: "100%", aspectRatio: "4 / 3", background: "var(--line-soft)" }} /> : (
            <img src={src} alt="Photo of the Kaleido screen at drop" style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", display: "block" }} />
          )}
          <button type="button" onClick={choose}
            style={{ position: "absolute", right: 12, bottom: 12, height: 36, padding: "0 14px", border: 0, borderRadius: 999, background: "rgba(14,19,17,.82)", color: "var(--paper)", fontSize: 12, fontWeight: 500, cursor: "pointer" }}>
            Replace photo
          </button>
        </>
      )}
    </div>
  );
}
