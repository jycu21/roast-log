import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { CreateRoastRecordRequest, Lot, LotProfile, Plan, RoastSummary, Roaster, RoasterSize, RunSheetRow } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { photoTakenAt, uploadable } from "../../../shared/lib/photo";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { BackIcon } from "../../../shared/ui/poster/icons";
import { EmptyBox } from "../../../shared/ui/poster/list-parts";
import { LoadFailed, PageBand, errorStyle, helperStyle } from "../../../shared/ui/poster/page";
import { PhotoPicker } from "../../../shared/ui/poster/photo-picker";
import { PHONE, useMediaQuery } from "../../../shared/ui/use-media-query";
import { kgText, lossText, lotTitle, stockAfterText } from "../../../entities/roast-log/display";
import { weightLossFraction } from "../../../entities/roast-log/maths";
import { batchState, localIso, nextRoastNumber, nthToday, parseGrams, planOptions, quickLots } from "../lib/pending";
import {
  addStep, btOf, changedSteps, changedValue, followedClaim, isDrop, removeStep, saveLabel, saveStep, valuesAt, type StepValues,
} from "../lib/record-table";
import { localDay } from "../../../shared/lib/local-day";

/** Everything Record roast picks from: lots with their stock, open plans, finished roasts and drafts. */
export const quickRecordResource = {
  key: "quick-record",
  load: async () => {
    const [{ lots }, plans, recorded, drafts] = await Promise.all([api.greenLots(), api.openPlans(), api.roastRecords(), api.draftRoasts()]);
    return { lots, plans, recorded, drafts };
  },
} satisfies ResourceSpec<unknown>;

export function QuickRecordPage({ lotId }: { lotId?: string }) {
  const { resource, reload } = useResource(quickRecordResource.load, quickRecordResource.key);
  const { roasters, current, select } = useCurrentRoaster();
  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state !== "ready") return null;
  if (current === null)
    return (
      <>
        <PageBand title="Record roast" />
        <p style={helperStyle}>
          There is no roaster to record on. <Link to="/roasters" style={{ textDecoration: "underline" }}>Add a roaster</Link> first.
        </p>
      </>
    );
  return <RecordRoast key={current.id} {...resource.data} roasters={roasters.data} roaster={current} select={select} lotId={lotId} reload={reload} />;
}

const sectionStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };
const labelStyle: CSSProperties = { color: "var(--ink)" };
const chipStyle = (on: boolean): CSSProperties => ({
  minHeight: 44, padding: "0 16px", borderRadius: 999, border: "1px solid var(--ink)", background: on ? "var(--ink)" : "transparent",
  color: on ? "var(--paper)" : "var(--ink)", fontFamily: "inherit", fontSize: 15, fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap",
});

/** When the roast came off the roaster: the first photo's own time, else now. */
const takenAt = async (photos: readonly File[]): Promise<Date> => {
  const first = photos[0];
  if (first === undefined) return new Date();
  try {
    return photoTakenAt(await first.arrayBuffer()) ?? new Date();
  } catch {
    return new Date();
  }
};

const message = (reason: unknown, fallback: string) => reason instanceof Error ? reason.message : fallback;

/** What the batch follows: the batch size's table, or a test plan for this coffee. */
type Source = { kind: "TABLE"; size: RoasterSize; rows: RunSheetRow[] } | { kind: "PLAN"; plan: Plan; rows: RunSheetRow[] }
  | { kind: "PROFILE"; profile: LotProfile; rows: RunSheetRow[] } | null;

function RecordRoast({
  lots, plans, recorded, drafts, roasters, roaster, select, lotId, reload,
}: {
  lots: readonly Lot[];
  plans: readonly Plan[];
  recorded: readonly RoastSummary[];
  drafts: readonly RoastSummary[];
  roasters: readonly Roaster[];
  roaster: Roaster;
  select: (roasterId: string) => void;
  lotId?: string;
  reload: () => Promise<void>;
}) {
  const phone = useMediaQuery(PHONE);
  const roasts = [...recorded, ...drafts];
  const offered = quickLots(lots, [], roasts, roaster.id);
  const [picked, setPicked] = useState<string | null>(lotId ?? offered[0]?.lot.id ?? null);
  const choice = offered.find((q) => q.lot.id === picked);
  const startSize = roaster.sizes.find(s => s.slotId === roaster.defaultSlotId) ?? null;
  const [slotId, setSlotId] = useState<string | null>(startSize?.slotId ?? null);
  const size = roaster.sizes.find(s => s.slotId === slotId) ?? null;
  const testPlans = plans.filter(p => p.lotId === picked && p.roasterId === roaster.id && p.roastId === null);
  const [planId, setPlanId] = useState<string | null>(null);
  const plan = testPlans.find(p => p.id === planId) ?? null;
  // The coffee's saved profile for this roaster and batch size comes first; the table stays one tap away.
  const [lotProfiles, setLotProfiles] = useState<{ lotId: string; profiles: LotProfile[] } | null>(null);
  useEffect(() => {
    if (picked === null) return;
    let live = true;
    api.lotProfiles(picked).then(profiles => { if (live) setLotProfiles({ lotId: picked, profiles }); }, () => {});
    return () => { live = false; };
  }, [picked]);
  const profile = (lotProfiles?.lotId === picked ? lotProfiles.profiles : [])
    .find(p => p.roasterId === roaster.id && size !== null && p.grams === size.grams) ?? null;
  const [tableOver, setTableOver] = useState<string | null>(null);
  const useProfile = profile !== null && tableOver !== profile.roastId;
  const source: Source = plan ? { kind: "PLAN", plan, rows: plan.rows }
    : useProfile ? { kind: "PROFILE", profile, rows: profile.rows }
    : size?.rows?.length ? { kind: "TABLE", size, rows: size.rows } : null;
  const sourceKey = plan ? `plan:${plan.id}:${plan.revision}` : useProfile ? `profile:${profile.roastId}`
    : size ? `table:${size.slotId}:${size.revision}` : "none";
  const [edit, setEdit] = useState<{ key: string; rows: RunSheetRow[] }>({ key: "", rows: [] });
  const rows = edit.key === sourceKey ? edit.rows : source?.rows ?? [];
  const setRows = (next: RunSheetRow[]) => setEdit({ key: sourceKey, rows: next });
  const changes = source ? changedSteps(source.rows, rows).size : 0;

  const [green, setGreen] = useState(startSize ? String(startSize.grams) : "");
  const [roasted, setRoasted] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [skipCupping, setSkipCupping] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The batch just saved: the page shows it as saved until Record next roast.
  const [just, setJust] = useState<{ number: string; lot: string; grams: number; unsure: boolean } | null>(null);
  const [stillCooling, setStillCooling] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<{ roast: RoastSummary; grams: string; error: string | null; unsure: boolean } | null>(null);
  const attempt = useRef<{ input: string; request: CreateRoastRecordRequest } | null>(null);
  const busy = useRef(false);

  const toWeigh = drafts
    .filter(d => d.roasterId === roaster.id && batchState(d) === "NEEDS_WEIGHT")
    .sort((a, b) => a.roastedAt.localeCompare(b.roastedAt));
  const number = nextRoastNumber(roasts);

  if (offered.length === 0)
    return (
      <>
        <Band roaster={roaster} roasts={roasts} />
        <EmptyBox heading="Add your first green lot" body="Every roast comes from a lot. Add one to track its stock and plan roasts from it."
          action={<Link to="/green-lots/new" className="btn" style={{ alignSelf: "flex-start" }}>Add green lot</Link>} />
      </>
    );

  const valid = parseGrams(green);
  const after = valid === null || choice === undefined ? null : stockAfterText(choice.lot.stockGrams, valid);
  const locked = savedId !== null || saving;

  const pickSize = (next: RoasterSize) => {
    setSlotId(next.slotId ?? null);
    setPlanId(null);
    setGreen(String(next.grams));
  };
  const pickPlan = (id: string) => {
    const next = testPlans.find(p => p.id === id) ?? null;
    setPlanId(next?.id ?? null);
    if (next) setGreen(String(next.grams));
  };

  const save = async (unsure: boolean, weighFirst = true) => {
    if (choice === undefined) return setError("Pick the coffee this roast came from.");
    if (valid === null) return setError("Enter the green weight in grams.");
    const out = roasted.trim() === "" ? null : parseGrams(roasted);
    if (roasted.trim() !== "" && out === null) return setError("Enter the roasted weight in grams, or leave it for later.");
    const waiting = toWeigh.find(d => !stillCooling.has(d.id));
    if (weighFirst && savedId === null && waiting) return setAsking({ roast: waiting, grams: "", error: null, unsure });
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      let id = savedId;
      if (id === null) {
        const claim = source === null ? null : unsure ? { followed: "UNSURE" as const } : followedClaim(source.rows, rows);
        const input = JSON.stringify([choice.lot.id, valid, out, slotId, plan?.id, plan?.revision, size?.revision, source?.kind, claim, skipCupping]);
        if (attempt.current?.input !== input) {
          const at = await takenAt(photos);
          attempt.current = { input, request: {
            requestId: crypto.randomUUID(), lotId: choice.lot.id, roasterId: roaster.id, chargeGrams: valid, roastedGrams: out,
            roastDate: localDay(at), roastedAt: localIso(at),
            ...(skipCupping ? { skipCupping: true } : {}),
            ...(source?.kind === "PLAN"
              ? { planId: source.plan.id, planRevision: source.plan.revision, confirmWeightDifference: source.plan.grams !== valid }
              : source?.kind === "PROFILE"
                ? { planId: null, profile: { roastId: source.profile.roastId } }
              : source?.kind === "TABLE"
                ? { planId: null, table: { slotId: source.size.slotId!, tableRevision: source.size.revision ?? 0, configRevision: roaster.configRevision ?? 0 } }
                : { planId: null, slotId: size?.slotId ?? null }),
            ...(claim ?? {}),
          } };
        }
        id = (await api.createRoastRecord(attempt.current!.request)).id;
        setSavedId(id);
      }
      const left = [...photos];
      while (left.length > 0) {
        await api.attach(id, await uploadable(left[0]!), { kind: "CURVE_SCREENSHOT" });
        left.shift();
        setPhotos([...left]);
      }
      setJust({ number, lot: choice.lot.name, grams: valid, unsure });
      setSavedId(null);
      attempt.current = null;
      setRoasted("");
      setEdit({ key: "", rows: [] });
      await reload();
    } catch (reason) {
      setError(message(reason, savedId === null ? "Couldn't save. Try again." : "Photo didn't upload. Try again."));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const weigh = async (roast: RoastSummary, grams: number | null, notTaken = false) => {
    await api.saveRoastedWeight(roast.id, grams, crypto.randomUUID(), roast.revision, notTaken);
    await reload();
  };

  return (
    <div className="quick" style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: phone ? 640 : 1200 }}>
      <Band roaster={roaster} roasts={roasts} just={just} />
      {toWeigh.length > 0 && <WeighStrip roasts={toWeigh} weigh={weigh} />}
      {just ? <section style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 480 }}>
        <button type="button" className="btn" onClick={() => setJust(null)} style={{ height: 56 }}>Record next roast</button>
        <Link to="/pending" className="btn2" style={{ minHeight: 56, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
          Done roasting · fill in details for {drafts.length}
        </Link>
        <span style={helperStyle}>
          Record next roast opens {number} with {[roaster.name, choice?.lot.name, size ? `${size.grams} g` : null].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1")} already picked.
        </span>
      </section> : <>

      <div style={phone ? { display: "flex", flexDirection: "column", gap: 22 } : { display: "grid", gridTemplateColumns: "minmax(320px, 420px) 1fr", gap: 32, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          {roasters.length > 1 && <section style={sectionStyle} role="radiogroup" aria-label="Roaster">
            <span className="lbl" style={labelStyle}>Roaster</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {roasters.map(r => <button key={r.id} type="button" role="radio" aria-checked={r.id === roaster.id} disabled={locked}
                onClick={() => select(r.id)} style={chipStyle(r.id === roaster.id)}>{r.name}</button>)}
            </div>
          </section>}

          <section style={sectionStyle}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="lbl" style={labelStyle}>Coffee</span>
              <select className="in" aria-label="Coffee" value={picked ?? ""} disabled={locked} style={{ height: 52, fontSize: 16 }}
                onChange={e => { setPicked(e.target.value); setPlanId(null); }}>
                {offered.map(({ lot }) => <option key={lot.id} value={lot.id}>
                  {lotTitle(lot)}{lot.stockGrams === null ? "" : ` · ${kgText(lot.stockGrams)} kg left`}
                </option>)}
              </select>
            </label>
          </section>

          {roaster.sizes.length === 0
            ? <p style={{ ...helperStyle, border: "1px dashed var(--muted)", padding: 14, margin: 0 }}>
                No batch sizes set up for {roaster.name} yet. Add one on the <Link to="/roasters">Roasters</Link> page.
              </p>
            : <section style={sectionStyle} role="radiogroup" aria-label="Batch size">
                <span className="lbl" style={labelStyle}>Batch size</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {[...roaster.sizes].sort((a, b) => a.grams - b.grams).map(s => {
                    const on = !plan && s.slotId === slotId;
                    return <button key={s.slotId} type="button" role="radio" aria-checked={on} disabled={locked} onClick={() => pickSize(s)} style={chipStyle(on)}>
                      {s.grams} g{s.slotId === roaster.defaultSlotId ? " · default" : ""}
                    </button>;
                  })}
                </div>
                {testPlans.length > 0 && <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span style={helperStyle}>Or follow a test plan for this coffee</span>
                  <select className="in" aria-label="Test plan" value={plan?.id ?? ""} disabled={locked} onChange={e => pickPlan(e.target.value)}>
                    <option value="">No test plan</option>
                    {planOptions(testPlans).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>}
                {!plan && profile && size && <div role="radiogroup" aria-label="Steps from" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" role="radio" aria-checked={useProfile} disabled={locked} onClick={() => setTableOver(null)} style={chipStyle(useProfile)}>
                    {profile.name} profile <span style={{ fontWeight: 400 }}>from {profile.roastNumber}</span>
                  </button>
                  <button type="button" role="radio" aria-checked={!useProfile} disabled={locked || !size.rows?.length}
                    onClick={() => setTableOver(profile.roastId)} style={chipStyle(!useProfile)}>
                    {size.grams} g table
                  </button>
                </div>}
              </section>}

          <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="lbl" style={labelStyle}>Green in · g</span>
              <input className="in" aria-label="Green in · g" inputMode="decimal" value={green} disabled={locked}
                aria-invalid={green !== "" && valid === null ? true : undefined} onChange={e => setGreen(e.target.value)}
                style={{ fontSize: 24, height: 56, fontWeight: 500 }} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="lbl" style={labelStyle}>Roasted out · g</span>
              <input className="in" aria-label="Roasted out · g" inputMode="decimal" placeholder="After cooling" value={roasted} disabled={locked}
                onChange={e => setRoasted(e.target.value)} style={{ fontSize: 24, height: 56, fontWeight: 500 }} />
            </label>
            <span style={{ ...helperStyle, gridColumn: "1 / -1" }}>
              {roasted.trim() === "" ? "Leave roasted out empty while it cools. The next save asks for it." : `Weight loss ${lossText(lossOf(valid, parseGrams(roasted)))}`}
              {after === null ? "" : ` Stock after this roast: ${after}.`}
              {source !== null && source.kind !== "PLAN" && valid !== null && valid !== gramsOf(source) &&
                ` The ${source.kind === "TABLE" ? "table" : "profile"} is for ${gramsOf(source)} g. This roast is saved with a weight check and isn't compared with ${gramsOf(source)} g batches until you confirm the weight on its page.`}
            </span>
          </section>

          <section style={sectionStyle}>
            <span className="lbl" style={labelStyle}>Photo of the screen</span>
            <PhotoPicker files={photos} onChange={setPhotos} camera={phone} />
          </section>

          <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", background: "var(--card)", border: "1px solid var(--line)", cursor: locked ? "default" : "pointer" }}>
            <input type="checkbox" checked={skipCupping} disabled={locked} onChange={(e) => setSkipCupping(e.target.checked)}
              style={{ width: 18, height: 18, marginTop: 2, accentColor: "var(--ink)" }} />
            <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 500 }}>Skip cupping queue</span>
              <span style={helperStyle}>Don't show this roast under “Not cupped yet” or on the cupping table. Useful for older roasts.</span>
            </span>
          </label>
        </div>

        <section style={sectionStyle} aria-label="Table">
          {source === null
            ? size && <p style={{ ...helperStyle, border: "1px dashed var(--muted)", padding: 16, margin: 0 }}>
                No table saved for {size.grams} g yet. This batch saves without a table. A table for this size can be added on the <Link to="/roasters">Roasters</Link> page.
              </p>
            : <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", background: "var(--ink)", color: "var(--paper)" }}>
                  <span style={{ fontSize: 16, fontWeight: 600 }}>{source.kind === "PLAN" ? "Test plan" : source.kind === "PROFILE" ? `${source.profile.name} profile` : `${source.size.grams} g table`}</span>
                  {chargeOf(source) !== null && <span className="lbl" style={{ color: "var(--line)" }}>Charge {chargeOf(source)} °C</span>}
                </div>
                {phone
                  ? <PhoneTable table={source.rows} rows={rows} roaster={roaster} setRows={setRows} locked={locked} />
                  : <DesktopTable table={source.rows} rows={rows} roaster={roaster} setRows={setRows} locked={locked} />}
                {changes > 0 && <span style={{ fontSize: 14, fontWeight: 500, padding: "10px 12px", background: "var(--neon)" }}>
                  {changes} {changes === 1 ? "change" : "changes"} from the {source.kind === "PROFILE" ? "profile" : "table"}.
                </span>}
              </>}
        </section>
      </div>

      {asking && <section aria-label="Roasted weight first" className="card" style={{ ...sectionStyle, padding: 16, background: "var(--lime)" }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>Weigh {asking.roast.number} first</span>
        <span style={helperStyle}>{asking.roast.lotTitle} · {asking.roast.chargeGrams} g green. Save its roasted weight before {number}.</span>
        <input className="in" aria-label={`Roasted weight of ${asking.roast.number} · g`} inputMode="decimal" value={asking.grams} autoFocus
          onChange={e => setAsking({ ...asking, grams: e.target.value, error: null })} style={{ fontSize: 22, height: 52 }} />
        {asking.error && <p role="alert" style={errorStyle}>{asking.error}</p>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn" disabled={saving} onClick={async () => {
            const grams = parseGrams(asking.grams);
            if (grams === null) return setAsking({ ...asking, error: "Enter the roasted weight in grams." });
            try {
              await weigh(asking.roast, grams);
            } catch (reason) {
              return setAsking({ ...asking, error: message(reason, "Weight didn't save. Try again, or choose Still cooling.") });
            }
            setAsking(null);
            void save(asking.unsure, false);
          }}>Save weight and {number}</button>
          <button type="button" className="btn2" disabled={saving} onClick={() => {
            setStillCooling(new Set([...stillCooling, asking.roast.id]));
            setAsking(null);
            void save(asking.unsure, false);
          }}>Still cooling</button>
        </div>
      </section>}

      <div className="form-bar" style={{ position: "sticky", bottom: 0, background: "var(--paper)", borderTop: "1px solid var(--ink)", padding: "12px 0 calc(16px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 8 }}>
        {error === null ? null : <p role="alert" style={{ ...errorStyle, textAlign: "center" }}>{error}</p>}
        <button type="button" className="btn" style={{ width: "100%", boxSizing: "border-box" }} disabled={saving || asking !== null} onClick={() => void save(false)}>
          {saveLabel(number, changes)}
        </button>
        {source !== null && <button type="button" className="btn2" style={{ width: "100%", boxSizing: "border-box" }} disabled={saving || asking !== null}
          onClick={() => void save(true)}>Not sure what was followed · check at end of day</button>}
      </div>
      </>}
    </div>
  );
}

const lossOf = (green: number | null, roasted: number | null) =>
  green === null || roasted === null ? null : weightLossFraction(green, roasted);

const chargeOf = (source: NonNullable<Source>) =>
  source.kind === "PLAN" ? source.plan.chargeC : source.kind === "PROFILE" ? source.profile.chargeC : source.size.chargeC;
const gramsOf = (source: NonNullable<Source>) =>
  source.kind === "PLAN" ? source.plan.grams : source.kind === "PROFILE" ? source.profile.grams : source.size.grams;

function WeighStrip({ roasts, weigh }: { roasts: readonly RoastSummary[]; weigh: (roast: RoastSummary, grams: number | null, notTaken?: boolean) => Promise<void> }) {
  return (
    <section aria-label="To weigh" style={{ ...sectionStyle, background: "var(--lime)", padding: 14 }}>
      <span className="lbl" style={labelStyle}>Roasted weight after cooling</span>
      {roasts.map(roast => <WeighRow key={roast.id} roast={roast} weigh={weigh} />)}
    </section>
  );
}

function WeighRow({ roast, weigh }: { roast: RoastSummary; weigh: (roast: RoastSummary, grams: number | null, notTaken?: boolean) => Promise<void> }) {
  const [grams, setGrams] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const value = parseGrams(grams);
  const run = async (next: number | null, notTaken = false) => {
    setBusy(true);
    try {
      await weigh(roast, next, notTaken);
    } catch (reason) {
      setError(message(reason, "Weight didn't save. Try again."));
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <span style={{ flex: "1 1 160px", fontSize: 14 }}><b>{roast.number}</b> · {roast.lotTitle} · {roast.chargeGrams} g</span>
      <input className="in" aria-label={`${roast.number} roasted · g`} inputMode="decimal" value={grams} onChange={e => { setGrams(e.target.value); setError(null); }}
        style={{ width: 110, height: 44, fontSize: 18 }} />
      <span style={{ ...helperStyle, width: 64 }}>{value === null ? "" : lossText(lossOf(roast.chargeGrams, value))}</span>
      <button type="button" className="btn" disabled={busy || value === null} onClick={() => void run(value)}>Save</button>
      <button type="button" className="btn2" disabled={busy} onClick={() => void run(null, true)}>Not taken</button>
      {error && <p role="alert" style={{ ...errorStyle, flexBasis: "100%", margin: 0 }}>{error}</p>}
    </div>
  );
}

interface TableProps {
  table: RunSheetRow[];
  rows: RunSheetRow[];
  roaster: Roaster;
  setRows: (rows: RunSheetRow[]) => void;
  locked: boolean;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
/** Where a step starts: Charge, a BT, or a time for older sheets. */
const btText = (row: RunSheetRow) => {
  const t = row.time;
  return t.kind === "CHARGE" ? "Charge" : t.kind === "BT" ? `${t.c} °C` : t.kind === "CLOCK" ? clock(t.seconds)
    : t.kind === "FC" ? `FC+${clock(t.seconds)}` : "—";
};
const valueText = (value: number | null | undefined) => value == null ? "—" : String(value);
const tableValue = (table: readonly RunSheetRow[], row: RunSheetRow, key: string) => {
  const index = table.findIndex(r => r.id === row.id);
  if (index < 0) return null;
  return key === "bt" ? btText(table[index]!) : valueText(table[index]!.settings[key]);
};

function PhoneTable({ table, rows, roaster, setRows, locked }: TableProps) {
  const [open, setOpen] = useState<{ id: string; values: StepValues; added: boolean } | null>(null);
  const controls = roaster.controls;
  const probe = roaster.btProbe ?? "BT";
  const close = () => setOpen(null);
  return (
    <div style={{ borderTop: "1px solid var(--ink)" }}>
      <div style={{ display: "grid", gridTemplateColumns: `1.3fr repeat(${controls.length}, 1fr)`, padding: "6px 12px" }} aria-hidden="true">
        <span className="lbl">BT</span>{controls.map(c => <span key={c.id} className="lbl" style={{ textAlign: "right" }}>{c.name}</span>)}
      </div>
      {rows.map((row, index) => {
        const isOpen = open?.id === row.id;
        const extra = !table.some(r => r.id === row.id);
        return (
          <div key={row.id} style={{ borderBottom: "1px solid var(--line)", background: isOpen ? "var(--card)" : undefined }}>
            <button type="button" aria-expanded={isOpen} disabled={locked}
              aria-label={`Step at ${btText(row)}${changedSteps(table, [row]).size ? ", changed" : ""}`}
              onClick={() => setOpen(isOpen ? null : { id: row.id, values: valuesAt(rows, index, controls), added: false })}
              style={{ width: "100%", boxSizing: "border-box", display: "grid", gridTemplateColumns: `1.3fr repeat(${controls.length}, 1fr)`, alignItems: "center", gap: 4, padding: "12px", border: 0, background: "transparent", fontFamily: "inherit", fontSize: 16, color: "var(--ink)", textAlign: "left", cursor: "pointer" }}>
              <Cell label={isDrop(row) ? "Drop" : extra ? "Extra" : null} changed={changedValue(table, row, "bt")} was={tableValue(table, row, "bt")} now={btText(row)} strong />
              {controls.map(c => <Cell key={c.id} changed={!isDrop(row) && changedValue(table, row, c.id)} was={tableValue(table, row, c.id)}
                now={isDrop(row) ? "" : valueText(row.settings[c.id])} right />)}
            </button>
            {isOpen && open && <StepEditor row={row} rowIndex={index} table={table} roaster={roaster} values={open.values}
              change={values => setOpen({ ...open, values })}
              cancel={() => { if (open.added) setRows(removeStep(rows, row.id)); close(); }}
              save={() => { setRows(saveStep(table, rows, row.id, open.values, controls)); close(); }}
              remove={extra ? () => { setRows(removeStep(rows, row.id)); close(); } : undefined} />}
          </div>
        );
      })}
      <button type="button" className="btn2" disabled={locked} style={{ marginTop: 10 }} onClick={() => {
        const next = addStep(rows, probe);
        setRows(next.rows);
        const index = next.rows.findIndex(r => r.id === next.id);
        setOpen({ id: next.id, values: valuesAt(next.rows, index, controls), added: true });
      }}>+ Add extra step</button>
    </div>
  );
}

function Cell({ label, changed, was, now, strong, right }: { label?: string | null; changed: boolean; was: string | null; now: string; strong?: boolean; right?: boolean }) {
  return (
    <span style={{ display: "flex", flexDirection: "column", alignItems: right ? "flex-end" : "flex-start", minWidth: 0 }}>
      {label && <span className="lbl" style={{ fontSize: 10 }}>{label}</span>}
      {changed && was !== null && <s style={{ fontSize: 12, color: "var(--muted)" }}>{was}</s>}
      <span style={{ fontWeight: strong ? 600 : 400, ...(changed ? { background: "var(--neon)", padding: "0 4px" } : {}) }}>{now}</span>
    </span>
  );
}

function StepEditor({ row, rowIndex, table, roaster, values, change, cancel, save, remove }: {
  row: RunSheetRow; rowIndex: number; table: RunSheetRow[]; roaster: Roaster; values: StepValues;
  change: (values: StepValues) => void; cancel: () => void; save: () => void; remove?: () => void;
}) {
  const own = table.findIndex(r => r.id === row.id);
  const fields = [
    ...(row.time.kind !== "BT" ? [] : [{ key: "bt", name: isDrop(row) ? "Drop at BT" : "At BT", unit: "°C", step: 1,
      value: values.bt, table: own >= 0 ? btOf(table[own]!) : null }]),
    ...(isDrop(row) ? [] : roaster.controls.map(c => ({ key: c.id, name: c.name, unit: c.unit, step: c.step,
      value: values.settings[c.id] ?? null, table: own >= 0 ? valuesAt(table, own, roaster.controls).settings[c.id] ?? null : null }))),
  ];
  const set = (key: string, value: number | null) =>
    change(key === "bt" ? { ...values, bt: value } : { ...values, settings: { ...values.settings, [key]: value } });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "4px 12px 14px" }} aria-label={`Edit step ${rowIndex + 1}`} role="group">
      {fields.map(f => (
        <div key={f.key} style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 8 }}>
          <span style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 15, fontWeight: 500 }}>{f.name}</span>
            <span style={helperStyle}>{own >= 0 ? `Table: ${f.table ?? "—"}` : "Extra step"}</span>
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button type="button" aria-label={`Lower ${f.name}`} className="btn2" style={{ width: 44, padding: 0 }}
              onClick={() => set(f.key, (f.value ?? 0) - f.step)}>−</button>
            <input className="in" aria-label={f.name} inputMode="decimal" value={f.value ?? ""} style={{ width: 72, height: 44, textAlign: "center", fontSize: 18,
              ...(f.value !== f.table ? { background: "var(--neon)" } : {}) }}
              onChange={e => set(f.key, e.target.value.trim() === "" ? null : Number.isFinite(Number(e.target.value)) ? Number(e.target.value) : f.value)} />
            <button type="button" aria-label={`Raise ${f.name}`} className="btn2" style={{ width: 44, padding: 0 }}
              onClick={() => set(f.key, (f.value ?? 0) + f.step)}>+</button>
          </span>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn2" style={{ flex: 1 }} onClick={cancel}>Cancel</button>
        <button type="button" className="btn" style={{ flex: 1 }} onClick={save}>Save change</button>
      </div>
      {remove && <button type="button" className="btn2" onClick={remove}>Remove step</button>}
    </div>
  );
}

function DesktopTable({ table, rows, roaster, setRows, locked }: TableProps) {
  const controls = roaster.controls;
  const typed = (row: RunSheetRow, index: number, key: string, text: string) => {
    const number = Number(text);
    if (text.trim() !== "" && !Number.isFinite(number)) return;
    const values = valuesAt(rows, index, controls);
    const value = text.trim() === "" ? null : number;
    setRows(saveStep(table, rows, row.id, key === "bt" ? { ...values, bt: value } : { ...values, settings: { ...values.settings, [key]: value } }, controls));
  };
  const undo = (row: RunSheetRow) => {
    const was = table.find(r => r.id === row.id);
    setRows(was ? rows.map(r => r.id === row.id ? was : r) : removeStep(rows, row.id));
  };
  return (
    <div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
        <thead>
          <tr style={{ borderBottom: "1px solid var(--ink)" }}>
            <th className="lbl" style={{ textAlign: "left", padding: 8 }}>BT · °C</th>
            {controls.map(c => <th key={c.id} className="lbl" style={{ textAlign: "right", padding: 8 }}>{c.name} · {c.unit}</th>)}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const dirty = changedSteps(table, [row]).size > 0;
            return (
              <tr key={row.id} style={{ borderBottom: "1px solid var(--line)", background: dirty ? "var(--neon-row)" : undefined }}>
                <td style={{ padding: 6 }}>
                  {row.time.kind !== "BT" ? <b>{btText(row)}</b> : <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {isDrop(row) && <span className="lbl">Drop</span>}
                    <BtInput key={`${row.id}:${btOf(row)}`} label={`BT at step ${index + 1}`} value={btOf(row)} disabled={locked}
                      changed={changedValue(table, row, "bt")} commit={text => typed(row, index, "bt", text)} />
                  </span>}
                </td>
                {controls.map(c => <td key={c.id} style={{ padding: 6, textAlign: "right" }}>
                  {isDrop(row) ? null : <input className="in" aria-label={`${c.name} at step ${index + 1}`} inputMode="decimal" disabled={locked}
                    value={row.settings[c.id] ?? ""} placeholder={valueText(valuesAt(rows, index, controls).settings[c.id])}
                    onChange={e => typed(row, index, c.id, e.target.value)}
                    style={{ width: 80, height: 38, textAlign: "right", ...(changedValue(table, row, c.id) ? { background: "var(--neon)", fontWeight: 600 } : {}) }} />}
                </td>)}
                <td style={{ padding: 6, textAlign: "right", width: 80 }}>
                  {dirty && <button type="button" className="btn2" disabled={locked} onClick={() => undo(row)}>{table.some(r => r.id === row.id) ? "Undo" : "Remove"}</button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <span style={{ ...helperStyle, display: "block", marginTop: 8 }}>Type over any number you changed. Tab moves to the next cell.</span>
      <button type="button" className="btn2" disabled={locked} style={{ marginTop: 10 }} onClick={() => setRows(addStep(rows, roaster.btProbe ?? "BT").rows)}>+ Add extra step</button>
    </div>
  );
}

/** Takes the BT when the cell is left, so the row does not move while it is typed. */
function BtInput({ label, value, disabled, changed, commit }: { label: string; value: number | null; disabled: boolean; changed: boolean; commit: (text: string) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  return <input className="in" aria-label={label} inputMode="numeric" disabled={disabled} value={text}
    onChange={e => setText(e.target.value)} onBlur={() => { if (text !== (value === null ? "" : String(value))) commit(text); }}
    style={{ width: 80, height: 38, ...(changed ? { background: "var(--neon)", fontWeight: 600 } : {}) }} />;
}

function Band({ roaster, roasts, just }: {
  roaster: Roaster; roasts: readonly RoastSummary[]; just?: { number: string; lot: string; grams: number; unsure: boolean } | null;
}) {
  const today = localDay(new Date());
  const count = roasts.filter((r) => r.roasterId === roaster.id && r.roastDate === today).length;
  return (
    <PageBand
      above={
        <Link to="/pending" aria-label="Back to roasts to finish" className="back-link" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <BackIcon />
          <span className="lbl">Roasts to finish · {roaster.name}</span>
        </Link>
      }
      title={just ? `${just.number} saved` : "Record roast"}
      below={just ? `${just.lot} · ${just.grams} g${just.unsure ? " · check at end of day" : ""}` : `${nextRoastNumber(roasts)} · ${nthToday(count + 1)}`}
      gap={10}
    />
  );
}
