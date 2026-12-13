import { useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { CreateRoastRecordRequest, Lot, Plan, RoastSummary, Roaster } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { photoTakenAt, uploadable } from "../../../shared/lib/photo";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { BackIcon } from "../../../shared/ui/poster/icons";
import { EmptyBox } from "../../../shared/ui/poster/list-parts";
import { LoadFailed, PageBand, errorStyle, helperStyle } from "../../../shared/ui/poster/page";
import { PhotoPicker } from "../../../shared/ui/poster/photo-picker";
import { kgText, lotTitle, stockAfterText } from "../../../entities/roast-log/display";
import { localIso, nextRoastNumber, nthToday, parseGrams, quickLots, startingGrams } from "../lib/pending";
import { localDay } from "../../../shared/lib/local-day";

/** Everything quick record picks from: lots with their stock, open plans, and every roast so far. */
export const quickRecordResource = {
  key: "quick-record",
  load: async () => {
    const [{ lots }, plans, recorded, drafts] = await Promise.all([api.greenLots(), api.openPlans(), api.roastRecords(), api.draftRoasts()]);
    return { lots, plans, roasts: [...recorded, ...drafts] };
  },
} satisfies ResourceSpec<unknown>;

export function QuickRecordPage({ lotId }: { lotId?: string }) {
  const { resource, reload } = useResource(quickRecordResource.load, quickRecordResource.key);
  const { roasters, current } = useCurrentRoaster();
  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (current === null) return null;
  return <QuickRecord key={current.id} {...resource.data} roaster={current} lotId={lotId} />;
}

const sectionStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };
const labelStyle: CSSProperties = { color: "var(--ink)" };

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

function QuickRecord({
  lots,
  plans,
  roasts,
  roaster,
  lotId,
}: {
  lots: readonly Lot[];
  plans: readonly Plan[];
  roasts: readonly RoastSummary[];
  roaster: Roaster;
  lotId?: string;
}) {
  const navigate = useNavigate();
  const offered = quickLots(lots, plans, roasts, roaster.id);
  const sizes = roaster.sizes.map((s) => s.grams).sort((a, b) => a - b);
  // Only a lot the page was opened from starts picked; otherwise the roaster picks.
  const first = offered.find((q) => q.lot.id === lotId);
  const [picked, setPicked] = useState<string | null>(null);
  const choice = offered.find((q) => q.lot.id === (picked ?? lotId));
  const [green, setGreen] = useState(() => {
    const grams = startingGrams(sizes, first?.plan ?? null);
    return grams === null ? "" : String(grams);
  });
  const [photos, setPhotos] = useState<File[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [slot, setSlot] = useState("");
  const [planChoice, setPlanChoice] = useState<string>();
  const attempt = useRef<CreateRoastRecordRequest | null>(null);
  const busy = useRef(false);

  if (offered.length === 0)
    return (
      <>
        <Band roaster={roaster} roasts={roasts} />
        <EmptyBox heading="Add your first green lot" body="Every roast comes from a lot. Add one to track its stock and plan roasts from it."
          action={<Link to="/green-lots/new" className="btn" style={{ alignSelf: "flex-start" }}>Add green lot</Link>} />
      </>
    );

  const valid = parseGrams(green);
  const available = plans.filter(p => p.lotId === choice?.lot.id && p.roasterId === roaster.id && p.roastId === null);
  const automatic = available.length === 1 && !available[0]!.sheet?.experimental && available[0]!.grams === valid ? available[0] : undefined;
  const selected = planChoice === undefined ? automatic : available.find(p => p.id === planChoice);
  const needsChoice = available.length > 0 && !selected && planChoice !== "";
  const changeWeight = (value: string) => {
    setSlot("");
    setGreen(value);
    setPlanChoice(undefined);
  };
  const pick = (id: string) => {
    setSlot("");
    setPlanChoice(undefined);
    setPicked(id);
    const plan = offered.find((q) => q.lot.id === id)?.plan ?? null;
    if (plan !== null) setGreen(String(plan.grams));
  };
  const after = valid === null || choice === undefined ? null : stockAfterText(choice.lot.stockGrams, valid);
  const name = choice === undefined ? null : lotTitle(choice.lot);

  const save = async () => {
    if (choice === undefined) return setError("Pick the green lot this roast came from.");
    if (valid === null) return setError("Enter a batch weight in grams.");
    if (needsChoice) return setError("Choose the plan you used or record without one.");
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      let id = savedId;
      if (id === null) {
        const previous = attempt.current;
        if (!previous || previous.lotId !== choice.lot.id || previous.chargeGrams !== valid ||
            previous.slotId !== (selected ? undefined : slot || null) || previous.planId !== (selected?.id ?? null) || previous.planRevision !== selected?.revision) {
          const at = await takenAt(photos);
          attempt.current = {
            requestId: crypto.randomUUID(), lotId: choice.lot.id, roasterId: roaster.id,
            slotId: selected ? undefined : slot || null,
            planId: selected?.id ?? null, planRevision: selected?.revision, chargeGrams: valid,
            confirmWeightDifference: !!selected && selected.grams !== valid,
            roastDate: localDay(at), roastedAt: localIso(at),
          };
        }
        id = (await api.createRoastRecord(attempt.current!)).id;
        setSavedId(id);
      }
      const left = [...photos];
      while (left.length > 0) {
        await api.attach(id, await uploadable(left[0]!), { kind: "CURVE_SCREENSHOT" });
        left.shift();
        setPhotos([...left]);
      }
      void navigate({ to: "/pending" });
    } catch (reason) {
      busy.current = false;
      setError(reason instanceof Error ? reason.message : savedId === null ? "Couldn't save. Try again." : "Photo didn't upload. Try again.");
      setSaving(false);
    }
  };

  return (
    <div className="quick" style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 640 }}>
      <Band roaster={roaster} roasts={roasts} />

      <section style={sectionStyle} role="radiogroup" aria-label="Green lot">
        <span className="lbl" style={labelStyle}>Green lot</span>
        {offered.map(({ lot, plan }) => {
          const on = lot.id === choice?.lot.id;
          return (
            <button key={lot.id} type="button" role="radio" aria-checked={on} onClick={() => pick(lot.id)} disabled={savedId !== null || saving}
              style={{ minHeight: 56, padding: "8px 14px", border: `1px solid ${on ? "var(--ink)" : "var(--line)"}`, background: on ? "var(--green-light)" : "var(--card)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, textAlign: "left", fontFamily: "inherit", color: "var(--ink)", cursor: "pointer" }}>
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 16, fontWeight: 600 }}>{lotTitle(lot)}</span>
                <span style={{ fontSize: 12, color: "#3A403C" }}>{[lot.origin, lot.process, plan === null ? null : "plan saved"].filter(Boolean).join(" · ")}</span>
              </span>
              <span style={{ fontSize: 13, whiteSpace: "nowrap" }}>{lot.stockGrams === null ? "Not tracked" : `${kgText(lot.stockGrams)} kg left`}</span>
            </button>
          );
        })}
        <span style={helperStyle}>
          {choice === undefined ? "Pick the lot this roast came from." : needsChoice ? "Choose a plan below or record without one." : !selected ? "Recording without a plan." : `Uses the saved plan for this lot (${selected.grams} g).`}
        </span>
      </section>

      <section style={sectionStyle}>
        <span className="lbl" style={labelStyle}>Batch size</span>
        {sizes.length === 0 ? null : (
          <div role="radiogroup" aria-label="Batch size" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
            {sizes.map((size) => {
              const on = valid === size;
              return (
                <button key={size} type="button" role="radio" aria-checked={on} onClick={() => changeWeight(String(size))} disabled={savedId !== null || saving}
                  style={{ height: 48, border: "1px solid var(--ink)", background: on ? "var(--ink)" : "transparent", color: on ? "var(--paper)" : "var(--ink)", fontFamily: "inherit", fontSize: 16, fontWeight: 500, cursor: "pointer" }}>
                  {size} g
                </button>
              );
            })}
          </div>
        )}
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lbl">Green weight · g</span>
          <input className="in" inputMode="decimal" value={green} disabled={savedId !== null || saving} aria-invalid={green !== "" && valid === null ? true : undefined}
            onChange={(event) => changeWeight(event.target.value)}
            style={{ fontSize: 24, height: 56, fontWeight: 500, ...(green !== "" && valid === null ? { borderColor: "var(--error)" } : {}) }} />
        </label>
        {available.length > 0 && <label>Plan for this batch
          <select className="in" value={selected?.id ?? (needsChoice ? "?" : "")} disabled={savedId !== null || saving}
            onChange={event => setPlanChoice(event.target.value)}>
            {needsChoice && <option disabled value="?">Choose a plan</option>}
            <option value="">Record without a plan</option>
            {available.map(p => <option key={p.id} value={p.id}>
              {p.sheet?.experimental ? "Experimental · " : ""}{p.sheet?.objective?.label ?? ""} {p.grams} g · {p.plannedFor ?? p.updatedAt} · {p.id.slice(-6)} · v{p.revision}
              {p.grams !== valid ? " · Use despite weight difference" : ""}
            </option>)}
          </select>
        </label>}
        {selected?.sheet && <small>{selected.sheet.objective?.label ?? "Unspecified objective"} · {selected.sheet.nominalGrams == null
          ? "Unassigned" : `${selected.sheet.nominalGrams} g slot`}{selected.sheet.experimental ? " · Experimental" : ""}</small>}
        {!selected && !needsChoice && choice && <details>
          <summary>Calibration slot · {slot ? "assigned" : "unassigned"}</summary>
          <label>Associate batch with<select className="in" disabled={savedId !== null || saving}
            value={slot} onChange={e => setSlot(e.target.value)}>
            <option value="">Unassigned</option>
            {roaster.sizes.map(size => <option key={size.slotId} value={size.slotId}>{size.grams} g</option>)}
          </select></label>
        </details>}
        {after === null ? null : <span style={helperStyle}>Stock after this roast: {after}</span>}
      </section>

      <section style={sectionStyle}>
        <span className="lbl" style={labelStyle}>Photos of the screen</span>
        <PhotoPicker files={photos} onChange={setPhotos} />
        <span style={helperStyle}>Get the event markers in frame. You can add more photos later.</span>
      </section>

      <div className="form-bar" style={{ position: "sticky", bottom: 0, background: "var(--paper)", borderTop: "1px solid var(--ink)", padding: "12px 0 calc(16px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 8 }}>
        {error === null ? null : <p role="alert" style={{ ...errorStyle, textAlign: "center" }}>{error}</p>}
        <button type="button" className="btn" style={{ width: "100%", boxSizing: "border-box" }} disabled={saving} onClick={() => void save()}>Save roast</button>
        <span style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>
          {choice === undefined ? "Pick a green lot to save." : needsChoice ? "Select a plan or record without one." : !selected ? `Saving takes ${green} g off ${name}.` : `Saving takes ${green} g off ${name} and locks its plan.`}
        </span>
      </div>
    </div>
  );
}

function Band({ roaster, roasts }: { roaster: Roaster; roasts: readonly RoastSummary[] }) {
  const today = localDay(new Date());
  const count = roasts.filter((r) => r.roasterId === roaster.id && r.roastDate === today).length;
  return (
    <PageBand
      above={
        <Link to="/pending" aria-label="Back to batches pending info" className="back-link" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <BackIcon />
          <span className="lbl">Batches pending info · {roaster.name}</span>
        </Link>
      }
      title="Record roast"
      below={`${nextRoastNumber(roasts)} · ${nthToday(count + 1)}`}
      gap={10}
    />
  );
}
