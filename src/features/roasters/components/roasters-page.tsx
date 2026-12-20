import { useEffect, useRef, useState } from "react";
import { api } from "../../../shared/api/client";
import type { Roaster, RoasterControl, RoasterSize } from "../../../shared/api/contracts";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { useCanEdit } from "../../../shared/session/can-edit";
import { PlusIcon } from "../../../shared/ui/poster/icons";
import { LoadFailed, PageBand, errorStyle, h2Style, helperStyle } from "../../../shared/ui/poster/page";
import { checkClocks } from "../../../entities/run-sheet/typed-time";
import { RunSheetTable } from "../../../entities/run-sheet/run-sheet-table";
import type { RunSheetRow } from "../../../entities/run-sheet/run-sheet";
import {
  cardInitial,
  cardMark,
  checkNewSize,
  columnsOf,
  controlLine,
  nearestSheetSize,
  sheetCount,
  sizeLine,
} from "../lib/roasters";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function RoastersPage() {
  const { roasters, current, select, put, reload } = useCurrentRoaster();
  const [adding, setAdding] = useState(false);
  const canEdit = useCanEdit();

  if (roasters.state === "loading") return <PageBand title="Roasters" />;
  if (roasters.state === "failed")
    return (
      <>
        <PageBand title="Roasters" />
        <LoadFailed error={roasters.error} retry={() => void reload()} />
      </>
    );

  return (
    <>
      <PageBand
        title="Roasters"
        note={roasters.data.length === 1 ? "1 machine" : `${roasters.data.length} machines`}
        actions={canEdit ? <button type="button" className="btn2" onClick={() => setAdding(true)}>Add roaster</button> : undefined}
      />
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 16 }}>
        {roasters.data.map((roaster) => (
          <RoasterCard key={roaster.id} roaster={roaster} selected={roaster.id === current?.id} onSelect={() => select(roaster.id)} />
        ))}
        {canEdit && <AddRoasterCard
          open={adding}
          onOpen={() => setAdding(true)}
          onAdded={(roaster) => {
            put(roaster);
            select(roaster.id);
            setAdding(false);
          }}
        />}
      </section>
      {current ? <RoasterDetail key={current.id} roaster={current} onSaved={put} /> : null}
      {current && canEdit ? <DeleteRoaster key={`delete-${current.id}`} roaster={current} onDeleted={() => void reload()} /> : null}
    </>
  );
}

/**
 * Asks once before deleting. Roasts and plans made on the roaster are never
 * deleted with it: they keep its name and run sheet columns.
 */
function DeleteRoaster({ roaster, onDeleted }: { roaster: Roaster; onDeleted: () => void }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const remove = async () => {
    setRemoving(true);
    try {
      await api.removeRoaster(roaster.id);
      onDeleted();
    } catch (reason) {
      setError(message(reason));
      setRemoving(false);
    }
  };

  if (!asking)
    return (
      <div>
        <button type="button" className="btn2" onClick={() => setAsking(true)}>Delete {roaster.name}</button>
      </div>
    );

  return (
    <section role="group" aria-label={`Delete ${roaster.name}`} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={{ margin: 0, fontSize: 15 }}>
        Delete {roaster.name}? Its controls, batch sizes and default sheets go. Roasts and plans made on it stay in the log with its name.
      </p>
      {error ? <p style={errorStyle}>{error}</p> : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn" disabled={removing} onClick={() => void remove()}>Delete {roaster.name}</button>
        <button type="button" className="btn2" disabled={removing} onClick={() => setAsking(false)}>Keep it</button>
      </div>
    </section>
  );
}

function RoasterCard({ roaster, selected, onSelect }: { roaster: Roaster; selected: boolean; onSelect: () => void }) {
  const sheets = sheetCount(roaster);
  return (
    <button
      type="button"
      className="grain"
      aria-label={roaster.name}
      aria-pressed={selected}
      onClick={onSelect}
      style={{
        background: selected ? "var(--lime)" : "var(--lime-soft)",
        color: "var(--ink)",
        border: 0,
        borderRadius: 0,
        // Compact on purpose, so the controls and sizes below show at a glance.
        padding: "16px 18px",
        display: "flex",
        alignItems: "center",
        gap: 18,
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span style={{ fontSize: 64, lineHeight: 0.8, fontWeight: 500, letterSpacing: "-.05em", flexShrink: 0 }}>{cardMark(roaster.name)}</span>
      <span style={{ display: "flex", flexDirection: "column", gap: 5, flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 18, fontWeight: 600 }}>{roaster.name.toUpperCase()}</span>
        {roaster.controls.length === 0 ? null : (
          <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".05em" }}>{controlLine(roaster.controls)}</span>
        )}
        <span style={{ fontSize: 13, fontWeight: 500 }}>
          {sheets === 0 ? "No default sheets" : `${sheets} of ${roaster.sizes.length} sizes have a run sheet`}
        </span>
      </span>
      <span
        aria-hidden="true"
        style={{
          width: 40, height: 40, border: `1.5px solid ${selected ? "rgba(22,21,18,.45)" : "rgba(79,64,54,.5)"}`, borderRadius: "50%",
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 500, flexShrink: 0, alignSelf: "flex-start",
        }}
      >
        {cardInitial(roaster.name)}
      </span>
    </button>
  );
}

const dashedCard = {
  border: "1.5px dashed #9A978D",
  background: "transparent",
  borderRadius: 0,
  minHeight: 90,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 10,
  fontSize: 15,
  fontWeight: 500,
  color: "var(--ink-text)",
} as const;

function AddRoasterCard({ open, onOpen, onAdded }: { open: boolean; onOpen: () => void; onAdded: (roaster: Roaster) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open)
    return (
      <button type="button" onClick={onOpen} style={{ ...dashedCard, flexDirection: "row", cursor: "pointer" }}>
        <PlusIcon size={24} />
        Add roaster
      </button>
    );

  const save = async () => {
    if (name.trim() === "") return;
    setSaving(true);
    try {
      onAdded(await api.createRoaster(name.trim()));
      setName("");
      setError(null);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      style={{ ...dashedCard, padding: 22, alignItems: "stretch" }}
    >
      <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="lbl">Name</span>
        <input className="in" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      {error ? <p style={errorStyle}>{error}</p> : null}
      <button type="submit" className="btn" disabled={saving || name.trim() === ""}>Add roaster</button>
    </form>
  );
}

function RoasterDetail({ roaster, onSaved }: { roaster: Roaster; onSaved: (roaster: Roaster) => void }) {
  const [selectedGrams, setSelectedGrams] = useState<number | null>(roaster.sizes[0]?.grams ?? null);
  const selected = roaster.sizes.find((s) => s.grams === selectedGrams) ?? roaster.sizes[0] ?? null;

  return (
    <>
      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <ControlsCard roaster={roaster} onSaved={onSaved} />
        <SizesCard roaster={roaster} selected={selected?.grams ?? null} onSelect={setSelectedGrams} onSaved={onSaved} />
      </section>
      {selected ? <DefaultSheetCard key={selected.grams} roaster={roaster} size={selected} onSaved={onSaved} /> : null}
    </>
  );
}

type ControlDraft = Omit<RoasterControl, "id" | "min" | "max" | "step"> & {
  id: string | null;
  key: string;
  min: string;
  max: string;
  step: string;
  choices: string;
};

const toDraft = (control: RoasterControl): ControlDraft => ({
  key: control.id,
  id: control.id,
  name: control.name,
  unit: control.unit,
  min: control.min === null ? "" : String(control.min),
  max: control.max === null ? "" : String(control.max),
  step: String(control.step), choices: control.allowed?.join(", ") ?? "",
});

const optionalNumber = (text: string): number | null | undefined => {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};

/** Drafts the server can take, or null while one is half typed. */
const toRequest = (drafts: readonly ControlDraft[]) => {
  const controls = [];
  for (const draft of drafts) {
    const min = optionalNumber(draft.min);
    const max = optionalNumber(draft.max);
    const step = Number(draft.step);
    if (draft.name.trim() === "" || min === undefined || max === undefined || !(step > 0)) return null;
    const allowed = draft.choices.trim() ? draft.choices.trim().split(/[,\s]+/).filter(Boolean).map(Number) : undefined;
    if (allowed && (!allowed.length || allowed.some(value => !Number.isFinite(value)))) return null;
    controls.push({ id: draft.id, name: draft.name.trim(), unit: draft.unit.trim(), min, max, step, allowed });
  }
  return { controls };
};

function ControlsCard({ roaster, onSaved }: { roaster: Roaster; onSaved: (roaster: Roaster) => void }) {
  const [drafts, setDrafts] = useState<ControlDraft[]>(() => roaster.controls.map(toDraft));
  const [error, setError] = useState<string | null>(null);

  const [probe, setProbe] = useState(roaster.btProbe ?? "");
  const save = async (next: readonly ControlDraft[], verify?: boolean) => {
    const body = toRequest(next);
    if (body === null) return setError("Check the control names, limits, steps and allowed numbers.");
    const unchanged = JSON.stringify(body.controls) === JSON.stringify(roaster.controls);
    if (unchanged && verify === undefined && probe.trim() === (roaster.btProbe ?? "")) return;
    try {
      const saved = await api.saveRoasterControls(roaster.id, { ...body, btProbe: probe.trim() || null,
        configRevision: roaster.configRevision, verified: verify === true });
      setDrafts(saved.controls.map(toDraft));
      setError(null);
      onSaved(saved);
    } catch (reason) {
      setError(message(reason));
    }
  };

  const canEdit = useCanEdit();
  const edit = (key: string, patch: Partial<ControlDraft>) =>
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const fields = [
    ["name", "Name"],
    ["unit", "Unit"],
    ["min", "Min"],
    ["max", "Max"],
    ["step", "Step"],
    ["choices", "Allowed values"],
  ] as const;

  return (
    <div className="card" style={{ flex: "3 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h2 style={h2Style}>Controls</h2>
        <span style={{ fontSize: 14, color: "var(--muted)" }}>Each control appears as a column on this roaster's run sheets.</span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 480, borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {fields.map(([, label]) => <th key={label} className="th">{label}</th>)}
              <th className="th"><span className="vh">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft) => (
              <tr key={draft.key} style={{ borderBottom: "1px solid var(--line)" }}>
                {fields.map(([field, label], at) => (
                  <td key={field} className="td" style={at === 0 ? { height: 60 } : undefined}>
                    <input
                      className="in"
                      aria-label={label}
                      inputMode={at >= 2 && field !== "choices" ? "decimal" : undefined}
                      value={draft[field]}
                      readOnly={!canEdit}
                      onChange={(event) => edit(draft.key, { [field]: event.target.value })}
                      onBlur={event => {
                        if (canEdit && !event.relatedTarget?.closest("[data-save-controls]")) void save(drafts);
                      }}
                    />
                  </td>
                ))}
                <td className="td">
                  {canEdit && <button
                    type="button"
                    aria-label={`Remove ${draft.name}`}
                    onClick={() => {
                      const next = drafts.filter((d) => d.key !== draft.key);
                      setDrafts(next);
                      void save(next);
                    }}
                    style={{ width: 44, height: 44, border: 0, background: "transparent", cursor: "pointer", fontSize: 20, color: "var(--muted)" }}
                  >
                    ×
                  </button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error ? <p style={errorStyle}>{error}</p> : null}
      {canEdit && <button
        type="button"
        className="btn2"
        style={{ alignSelf: "flex-start" }}
        onClick={() =>
          setDrafts((list) => [...list, { key: crypto.randomUUID(), id: null, name: "", unit: "", min: "", max: "", step: "1", choices: "" }])}
      >
        Add control
      </button>}
      <small>Allowed values · optional. Only these numbers can be typed. Separate with commas. Match what the controller shows.</small>
      <label>BT probe name · optional<input className="in" value={probe} readOnly={!canEdit} placeholder="e.g. BT"
        onChange={e => setProbe(e.target.value)} /></label>
      <small>Use the name shown on the controller display. No serial number needed.</small>
      {canEdit && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn2" data-save-controls onClick={() => void save(drafts, false)}>Save, not checked yet</button>
        <button type="button" className="btn2" data-save-controls onClick={() => void save(drafts, true)}>Save, matches the roaster</button>
      </div>}
      <small>{roaster.verified ? "Checked against the roaster" : "Not checked against the roaster yet"} · Version {roaster.configRevision ?? 0}</small>
      <small>Roasts are only compared when the controls are checked against the roaster.</small>
    </div>
  );
}

function SizesCard({
  roaster,
  selected,
  onSelect,
  onSaved,
}: {
  roaster: Roaster;
  selected: number | null;
  onSelect: (grams: number) => void;
  onSaved: (roaster: Roaster) => void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const canEdit = useCanEdit();

  const add = async () => {
    const checked = checkNewSize(draft, roaster.sizes);
    if (!checked.ok) return setError(checked.message);
    try {
      onSaved(await api.saveRoasterSize(roaster.id, checked.grams, { chargeC: null, rows: null }));
      onSelect(checked.grams);
      setDraft("");
      setError(null);
    } catch (reason) {
      setError(message(reason));
    }
  };

  const makeDefault = async (slotId: string) => {
    try {
      onSaved(await api.setDefaultSize(roaster.id, slotId));
    } catch (reason) {
      setError(message(reason));
    }
  };

  const remove = async (grams: number) => {
    try {
      onSaved(await api.removeRoasterSize(roaster.id, grams));
    } catch (reason) {
      setError(message(reason));
    }
  };

  return (
    <div className="card" style={{ flex: "2 1 340px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={h2Style}>Batch sizes</h2>
      <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>Each batch size has its own default run sheet and charge BT.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
        {roaster.sizes.map((size) => {
          const on = size.grams === selected;
          const has = size.rows !== null;
          const edge = on ? "var(--green-light)" : has ? "var(--line-soft)" : "#9A978D";
          return (
            <div
              key={size.grams}
              style={{
                position: "relative",
                borderRadius: 0,
                background: on ? "var(--green-light)" : has ? "var(--line-soft)" : "transparent",
                color: on ? "var(--ink)" : has ? "var(--ink-text)" : "var(--muted)",
                border: `1.5px ${has || on ? "solid" : "dashed"} ${edge}`,
                boxSizing: "border-box",
              }}
            >
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${size.grams} g, ${sizeLine(size)}`}
                onClick={() => onSelect(size.grams)}
                style={{ width: "100%", boxSizing: "border-box", border: 0, background: "transparent", color: "inherit", padding: 14, textAlign: "left", display: "flex", flexDirection: "column", gap: 6, cursor: "pointer", fontFamily: "inherit" }}
              >
                <span style={{ fontSize: 26, fontWeight: 500, paddingRight: 24 }}>{size.grams} g</span>
                <span style={{ fontSize: 13 }}>{sizeLine(size)}</span>
              </button>
              {size.slotId === roaster.defaultSlotId
                ? <span className="lbl" style={{ display: "block", padding: "0 14px 12px", color: "inherit" }}>Default for every coffee</span>
                : canEdit && on && size.slotId && <button type="button" onClick={() => void makeDefault(size.slotId!)}
                    style={{ margin: "0 14px 12px", padding: 0, border: 0, background: "transparent", color: "inherit", fontFamily: "inherit", fontSize: 13, textAlign: "left", textDecoration: "underline", cursor: "pointer" }}>
                    Make default for every coffee
                  </button>}
              {canEdit && <button
                type="button"
                aria-label={`Remove ${size.grams} g`}
                onClick={() => void remove(size.grams)}
                style={{ position: "absolute", top: 6, right: 6, width: 32, height: 32, border: 0, borderRadius: "50%", background: "transparent", color: "inherit", fontSize: 18, cursor: "pointer", opacity: 0.7 }}
              >
                ×
              </button>}
            </div>
          );
        })}
      </div>
      {canEdit && <div style={{ display: "flex", alignItems: "flex-end", gap: 8, borderTop: "1px solid var(--line-soft)", paddingTop: 14 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
          <span className="lbl">New batch size · g</span>
          <input
            className="in"
            type="number"
            inputMode="decimal"
            min={100}
            step="any"
            placeholder="e.g. 750"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") void add();
            }}
          />
        </label>
        <button type="button" className="btn" style={{ height: 44 }} onClick={() => void add()}>Add size</button>
      </div>}
      {error ? <p style={errorStyle}>{error}</p> : null}
      {canEdit && <p style={helperStyle}>New sizes start blank. Copy from the closest batch size or build from scratch.</p>}
    </div>
  );
}

function DefaultSheetCard({ roaster, size, onSaved }: { roaster: Roaster; size: RoasterSize; onSaved: (roaster: Roaster) => void }) {
  const columns = columnsOf(roaster.controls);
  const [rows, setRows] = useState<RunSheetRow[]>(() => (size.rows ?? []) as RunSheetRow[]);
  const [charge, setCharge] = useState(size.chargeC === null ? "" : String(size.chargeC));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editor = useRef<HTMLElement>(null);
  const [manual, setManual] = useState(false);
  const nearest = nearestSheetSize(roaster.sizes, size.grams);
  const canEdit = useCanEdit();

  useEffect(() => {
    setRows((size.rows ?? []) as RunSheetRow[]);
    setCharge(size.chargeC === null ? "" : String(size.chargeC));
  }, [size]);

  const save = async () => {
    if (!checkClocks(editor.current)) return setError("Use m:ss for times, for example 4:05.");
    const chargeC = charge.trim() === "" ? null : Number(charge);
    if (chargeC !== null && !Number.isFinite(chargeC)) return setError("Enter the charge BT in °C.");
    setSaving(true);
    try {
      onSaved(await api.saveRoasterSize(roaster.id, size.grams, { revision: size.revision, chargeC, rows }));
      setError(null);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section ref={editor} className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lbl">Default run sheet · {roaster.name}</span>
          <h2 style={{ margin: 0, fontSize: 40, fontWeight: 500, letterSpacing: "-.03em" }}>{size.grams} g</h2>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, width: 140 }}>
            <span className="lbl">Charge BT · °C</span>
            <input className="in" inputMode="decimal" value={charge} readOnly={!canEdit} onChange={(event) => setCharge(event.target.value)} />
          </label>
          {canEdit && nearest ? (
            <button
              type="button"
              className="btn2"
              onClick={() => {
                setRows(nearest.rows as RunSheetRow[]);
                setCharge(nearest.chargeC === null ? "" : String(nearest.chargeC));
              }}
            >
              Copy from {nearest.grams} g
            </button>
          ) : null}
          {canEdit && <button type="button" className="btn" disabled={saving} onClick={() => void save()}>Save sheet</button>}
        </div>
      </div>
      {canEdit && !manual && <button className="btn2" type="button" onClick={() => setManual(true)}>Edit when each step starts</button>}
      <RunSheetTable manual={manual} probe={roaster.btProbe} columns={columns} rows={rows} onChange={canEdit ? setRows : undefined} variant="plain" timeWidth={114} stageWidth="auto" settingWidth={90} />
      {error ? <p style={errorStyle}>{error}</p> : null}
    </section>
  );
}
