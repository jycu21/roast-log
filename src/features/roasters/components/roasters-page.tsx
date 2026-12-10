import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type { Roaster, RoasterControl, RoasterSize } from "../../../shared/api/contracts";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { PlusIcon } from "../../../shared/ui/poster/icons";
import { LoadFailed, PageBand, errorStyle, h2Style, helperStyle } from "../../../shared/ui/poster/page";
import { RunSheetTable, blankRow } from "../../../entities/run-sheet/run-sheet-table";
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
        note={`${roasters.data.length} machines`}
        actions={<button type="button" className="btn2" onClick={() => setAdding(true)}>Add roaster</button>}
      />
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 16 }}>
        {roasters.data.map((roaster) => (
          <RoasterCard key={roaster.id} roaster={roaster} selected={roaster.id === current?.id} onSelect={() => select(roaster.id)} />
        ))}
        <AddRoasterCard
          open={adding}
          onOpen={() => setAdding(true)}
          onAdded={(roaster) => {
            put(roaster);
            select(roaster.id);
            setAdding(false);
          }}
        />
      </section>
      {current ? <RoasterDetail key={current.id} roaster={current} onSaved={put} /> : null}
    </>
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
        padding: "20px 22px",
        // The design's card is a link, sized content-box: 280 plus its padding.
        boxSizing: "content-box",
        minHeight: 280,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", width: "100%" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 22, fontWeight: 600 }}>{roaster.name.toUpperCase()}</span>
          <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".05em" }}>{controlLine(roaster.controls)}</span>
        </div>
        <span
          aria-hidden="true"
          style={{
            width: 48, height: 48, border: `1.5px solid ${selected ? "rgba(22,21,18,.45)" : "rgba(79,64,54,.5)"}`, borderRadius: "50%",
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, fontWeight: 500, flexShrink: 0,
          }}
        >
          {cardInitial(roaster.name)}
        </span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", rowGap: 8, width: "100%" }}>
        <span style={{ fontSize: 112, lineHeight: 0.8, fontWeight: 500, letterSpacing: "-.05em" }}>{cardMark(roaster.name)}</span>
        <span style={{ fontSize: 13, fontWeight: 500, textAlign: "right", whiteSpace: "nowrap", marginLeft: "auto" }}>
          {sheets === 0 ? "No default sheets" : (
            <>{sheets} of {roaster.sizes.length} sizes<br />have a run sheet</>
          )}
        </span>
      </div>
    </button>
  );
}

const dashedCard = {
  border: "1.5px dashed #9A978D",
  background: "transparent",
  borderRadius: 0,
  minHeight: 280,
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
      <button type="button" onClick={onOpen} style={{ ...dashedCard, cursor: "pointer" }}>
        <PlusIcon />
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
};

const toDraft = (control: RoasterControl): ControlDraft => ({
  key: control.id,
  id: control.id,
  name: control.name,
  unit: control.unit,
  min: control.min === null ? "" : String(control.min),
  max: control.max === null ? "" : String(control.max),
  step: String(control.step),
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
    controls.push({ id: draft.id, name: draft.name.trim(), unit: draft.unit.trim(), min, max, step });
  }
  return { controls };
};

function ControlsCard({ roaster, onSaved }: { roaster: Roaster; onSaved: (roaster: Roaster) => void }) {
  const [drafts, setDrafts] = useState<ControlDraft[]>(() => roaster.controls.map(toDraft));
  const [error, setError] = useState<string | null>(null);

  const save = async (next: readonly ControlDraft[]) => {
    const body = toRequest(next);
    if (body === null) return;
    const unchanged = JSON.stringify(body.controls) === JSON.stringify(roaster.controls);
    if (unchanged) return;
    try {
      const saved = await api.saveRoasterControls(roaster.id, body);
      setDrafts(saved.controls.map(toDraft));
      setError(null);
      onSaved(saved);
    } catch (reason) {
      setError(message(reason));
    }
  };

  const edit = (key: string, patch: Partial<ControlDraft>) =>
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const fields = [
    ["name", "Name"],
    ["unit", "Unit"],
    ["min", "Min"],
    ["max", "Max"],
    ["step", "Step"],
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
                      inputMode={at >= 2 ? "decimal" : undefined}
                      value={draft[field]}
                      onChange={(event) => edit(draft.key, { [field]: event.target.value })}
                      onBlur={() => void save(drafts)}
                    />
                  </td>
                ))}
                <td className="td">
                  <button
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
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error ? <p style={errorStyle}>{error}</p> : null}
      <button
        type="button"
        className="btn2"
        style={{ alignSelf: "flex-start" }}
        onClick={() =>
          setDrafts((list) => [...list, { key: crypto.randomUUID(), id: null, name: "", unit: "", min: "", max: "", step: "1" }])}
      >
        Add control
      </button>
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
      <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>Each batch size has its own default run sheet and charge temp.</p>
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
                style={{ width: "100%", border: 0, background: "transparent", color: "inherit", padding: 14, textAlign: "left", display: "flex", flexDirection: "column", gap: 6, cursor: "pointer", fontFamily: "inherit" }}
              >
                <span style={{ fontSize: 26, fontWeight: 500 }}>{size.grams} g</span>
                <span style={{ fontSize: 13 }}>{sizeLine(size)}</span>
              </button>
              <button
                type="button"
                aria-label={`Remove ${size.grams} g`}
                onClick={() => void remove(size.grams)}
                style={{ position: "absolute", top: 6, right: 6, width: 32, height: 32, border: 0, borderRadius: "50%", background: "transparent", color: "inherit", fontSize: 18, cursor: "pointer", opacity: 0.7 }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, borderTop: "1px solid var(--line-soft)", paddingTop: 14 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
          <span className="lbl">New batch size · g</span>
          <input
            className="in"
            type="number"
            min={100}
            step={50}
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
      </div>
      {error ? <p style={errorStyle}>{error}</p> : null}
      <p style={helperStyle}>New sizes start blank. Copy from the closest batch size or build from scratch.</p>
    </div>
  );
}

function DefaultSheetCard({ roaster, size, onSaved }: { roaster: Roaster; size: RoasterSize; onSaved: (roaster: Roaster) => void }) {
  const columns = columnsOf(roaster.controls);
  const [rows, setRows] = useState<RunSheetRow[]>(() => (size.rows ?? []) as RunSheetRow[]);
  const [charge, setCharge] = useState(size.chargeC === null ? "" : String(size.chargeC));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nearest = nearestSheetSize(roaster.sizes, size.grams);

  useEffect(() => {
    setRows((size.rows ?? []) as RunSheetRow[]);
    setCharge(size.chargeC === null ? "" : String(size.chargeC));
  }, [size]);

  const save = async () => {
    const chargeC = charge.trim() === "" ? null : Number(charge);
    if (chargeC !== null && !Number.isFinite(chargeC)) return setError("Enter the charge temperature in °C.");
    setSaving(true);
    try {
      onSaved(await api.saveRoasterSize(roaster.id, size.grams, { chargeC, rows }));
      setError(null);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lbl">Default run sheet · {roaster.name}</span>
          <h2 style={{ margin: 0, fontSize: 40, fontWeight: 500, letterSpacing: "-.03em" }}>{size.grams} g</h2>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, width: 140 }}>
            <span className="lbl">Charge °C</span>
            <input className="in" inputMode="decimal" value={charge} onChange={(event) => setCharge(event.target.value)} />
          </label>
          {nearest ? (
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
          <button type="button" className="btn" disabled={saving} onClick={() => void save()}>Save sheet</button>
        </div>
      </div>
      <RunSheetTable columns={columns} rows={rows} onChange={setRows} variant="plain" timeWidth={90} stageWidth="auto" settingWidth={90} />
      {error ? <p style={errorStyle}>{error}</p> : null}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn2"
          style={{ height: 44 }}
          onClick={() => setRows((list) => [...list, blankRow(columns, list.at(-1)?.time ?? { kind: "CLOCK", seconds: 0 })])}
        >
          Add step
        </button>
        <p style={helperStyle}>Leave blank to hold the previous setting.</p>
      </div>
    </section>
  );
}
