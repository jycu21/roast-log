import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { Lot } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { LoadFailed, PageBand, errorStyle } from "../../../shared/ui/poster/page";
import {
  canAddProcess,
  displayTitle,
  draftOf,
  existingSpelling,
  fieldsOf,
  matchingProcesses,
  suggestionsFor,
  titleLine,
  type DraftField,
  type LotDraft,
  type SuggestedField,
} from "../lib/lot-form";
import { localDay } from "../../../shared/lib/local-day";

const today = () => localDay(new Date());

const cardTitle: CSSProperties = { margin: 0, fontSize: 22, fontWeight: 500 };

const invalidStyle: CSSProperties = { borderColor: "var(--error)" };

export const editLotResource = (lotId: string) =>
  ({ key: `lot-form:${lotId}`, load: () => api.greenLot(lotId) }) satisfies ResourceSpec<unknown>;

export const lotsResource = { key: "green-lots", load: api.greenLots } satisfies ResourceSpec<unknown>;

export function EditLot({ lotId }: { lotId: string }) {
  const spec = editLotResource(lotId);
  const { resource, reload } = useResource(spec.load, spec.key);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  return <LotFormPage lot={resource.data} />;
}

/** Add green lot, and Edit lot with the same form. */
export function LotFormPage({ lot }: { lot: Lot | null }) {
  const navigate = useNavigate();
  const router = useRouter();
  const { resource } = useResource(lotsResource.load, lotsResource.key);
  const [draft, setDraft] = useState<LotDraft>(() => draftOf(lot, today()));
  const [invalid, setInvalid] = useState<readonly DraftField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState<string[]>([]);

  const set = <K extends DraftField>(field: K, value: LotDraft[K]) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setInvalid((list) => list.filter((f) => f !== field));
  };

  const input = (field: DraftField, label: string, extra: { placeholder?: string; span?: boolean; inputMode?: "numeric" | "decimal" } = {}) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, ...(extra.span ? { gridColumn: "span 2" } : {}) }}>
      <span className="lbl">{label}</span>
      <input
        className="in"
        value={draft[field] as string}
        placeholder={extra.placeholder}
        inputMode={extra.inputMode}
        aria-invalid={invalid.includes(field) || undefined}
        style={invalid.includes(field) ? invalidStyle : undefined}
        onChange={(event) => set(field, event.target.value)}
      />
    </label>
  );

  const lots = resource.state === "ready" ? resource.data.lots : [];
  const combo = (field: SuggestedField, label: string, extra: { ariaLabel?: string; placeholder?: string; inputMode?: "numeric" } = {}) => (
    <Combo
      label={label}
      ariaLabel={extra.ariaLabel}
      placeholder={extra.placeholder}
      inputMode={extra.inputMode}
      value={draft[field]}
      options={suggestionsFor(lots, field)}
      invalid={invalid.includes(field)}
      onChange={(value) => set(field, value)}
    />
  );

  const save = async () => {
    const result = fieldsOf(draft);
    if (!result.ok) return setInvalid(result.invalid);
    setSaving(true);
    try {
      const saved = lot === null ? await api.createGreenLot(result.fields) : await api.saveGreenLot(lot.id, result.fields);
      void navigate({ to: "/green-lots/$lotId", params: { lotId: saved.id } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  };

  const processes = [...(resource.state === "ready" ? resource.data.processes : []), ...added];
  const preview = { name: draft.name, shortName: draft.shortName, origin: draft.origin, process: draft.process, cropYear: draft.cropYear || null };

  return (
    <>
      <PageBand
        above={<Link to="/lots" className="lbl">Green lots /</Link>}
        title={lot === null ? "New lot" : displayTitle(lot)}
        gap={10}
        actions={
          <>
            <button type="button" className="btn2" onClick={() => router.history.back()}>Cancel</button>
            <button type="button" className="btn" disabled={saving} onClick={() => void save()}>Save lot</button>
          </>
        }
      />
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}
      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div style={{ flex: "3 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <h2 style={cardTitle}>The coffee</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 16 }}>
              {input("name", "Name", { span: true })}
              {input("shortName", "Short name · used as display title")}
              {combo("origin", "Origin")}
              {combo("region", "Region")}
              {combo("variety", "Variety")}
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl">Altitude · m</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {combo("altitudeMin", "", { ariaLabel: "Lowest altitude", placeholder: "From", inputMode: "numeric" })}
                  <span style={{ color: "var(--muted)" }}>to</span>
                  {combo("altitudeMax", "", { ariaLabel: "Highest altitude", placeholder: "To", inputMode: "numeric" })}
                </div>
              </div>
              {combo("supplier", "Supplier")}
              {combo("cropYear", "Crop year")}
              {input("received", "Received")}
            </div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Only the name is required.</p>
          </div>
          <ProcessCard
            processes={processes}
            selected={draft.process}
            onSelect={(process) => set("process", process)}
            onAdd={(process) => {
              setAdded((list) => [...list, process]);
              set("process", process);
            }}
          />
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <h2 style={cardTitle}>Green weight</h2>
              <div role="radiogroup" aria-label="Track green weight" style={{ display: "flex", background: "var(--line-soft)", borderRadius: 999, padding: 4 }}>
                <Toggle checked={draft.tracked} onClick={() => set("tracked", true)}>Track weight</Toggle>
                <Toggle checked={!draft.tracked} onClick={() => set("tracked", false)}>Not tracked</Toggle>
              </div>
            </div>
            {draft.tracked ? (
              <>
                <label style={{ display: "flex", flexDirection: "column", gap: 6, maxWidth: 260 }}>
                  <span className="lbl">Received weight · g</span>
                  <input className="in" inputMode="numeric" value={draft.receivedGrams}
                    aria-invalid={invalid.includes("receivedGrams") || undefined}
                    style={invalid.includes("receivedGrams") ? invalidStyle : undefined}
                    onChange={(event) => set("receivedGrams", event.target.value)} />
                </label>
                <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>Stock counts down by each charge you roast from this lot.</p>
              </>
            ) : null}
          </div>
        </div>
        <aside style={{ flex: "2 1 340px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 24 }}>
          <div className="grain title-preview" style={{ background: "var(--lime)", color: "var(--ink)", borderRadius: 0, padding: 22, minHeight: 260, display: "flex", flexDirection: "column", justifyContent: "space-between", boxSizing: "border-box" }}>
            <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".05em" }}>TITLE PREVIEW</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ fontSize: 64, lineHeight: 0.9, fontWeight: 500, letterSpacing: "-.04em", overflowWrap: "anywhere" }}>{displayTitle(preview)}</span>
              <span style={{ fontSize: 13, fontWeight: 500, letterSpacing: ".04em" }}>{titleLine(preview)}</span>
            </div>
          </div>
          <div style={{ background: "var(--lime-soft)", borderRadius: 0, padding: 22, display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={cardTitle}>Density and moisture</h2>
            <p style={{ margin: 0, fontSize: 14, color: "#2E3430" }}>Optional. Leave blank if you didn't measure.</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 12 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl" style={{ color: "#3A403C" }}>Density · g/L</span>
                <input className="in" placeholder="e.g. 780" inputMode="decimal" value={draft.density}
                  aria-invalid={invalid.includes("density") || undefined}
                  style={invalid.includes("density") ? invalidStyle : undefined}
                  onChange={(event) => set("density", event.target.value)} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl" style={{ color: "#3A403C" }}>Moisture · %</span>
                <input className="in" placeholder="e.g. 10.8" inputMode="decimal" value={draft.moisture}
                  aria-invalid={invalid.includes("moisture") || undefined}
                  style={invalid.includes("moisture") ? invalidStyle : undefined}
                  onChange={(event) => set("moisture", event.target.value)} />
              </label>
            </div>
            <div style={{ borderTop: "1px solid var(--ink-text)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="lbl" style={{ color: "#3A403C" }}>Jug method</span>
              <ol style={{ margin: 0, paddingLeft: 18, listStyle: "decimal", fontSize: 14, lineHeight: 1.5, display: "flex", flexDirection: "column", gap: 4 }}>
                <li>Tare a 1 L jug on the scale.</li>
                <li>Fill with green beans until heaped over the rim. Don't shake or tap.</li>
                <li>Level the top with a ruler.</li>
                <li>Weigh it. The weight in grams is the density in g/L.</li>
              </ol>
            </div>
          </div>
        </aside>
      </section>
    </>
  );
}

/**
 * A text field that offers what earlier lots used. Typing filters the list; picking one uses
 * that spelling, and anything new is kept as typed and joins the list once the lot is saved.
 */
function Combo({ label, ariaLabel, placeholder, inputMode, value, options, invalid, onChange }: {
  label: string;
  ariaLabel?: string;
  placeholder?: string;
  inputMode?: "numeric";
  value: string;
  options: readonly string[];
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const shown = matchingProcesses(options, value);
  const isNew = canAddProcess(options, value);
  const rows = [...shown, ...(isNew ? [value.trim()] : [])];
  const pick = (picked: string) => {
    onChange(picked);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, position: "relative", minWidth: 0, flex: 1 }}>
      {label ? <span className="lbl" id={`${id}-label`}>{label}</span> : null}
      <input
        className="in"
        role="combobox"
        aria-labelledby={label ? `${id}-label` : undefined}
        aria-label={ariaLabel}
        aria-expanded={open && rows.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        placeholder={placeholder}
        inputMode={inputMode}
        value={value}
        style={invalid ? invalidStyle : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
          const spelled = existingSpelling(options, value).trim();
          if (spelled !== value) onChange(spelled);
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((index) => (rows.length === 0 ? -1 : (index + step + rows.length) % rows.length));
          } else if (event.key === "Enter" && open && active >= 0 && rows[active] !== undefined) {
            event.preventDefault();
            pick(rows[active]);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && rows.length > 0 ? (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label={label || ariaLabel}
          style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 30, marginTop: 4, maxHeight: 240, overflowY: "auto", background: "var(--card)", border: "1px solid #CFCCC2", borderRadius: 3, boxShadow: "0 6px 18px rgba(22,21,18,.12)", fontSize: 15 }}
        >
          {rows.map((row, index) => {
            const adding = isNew && index === rows.length - 1;
            return (
              <div
                key={adding ? "+new" : row}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(row)}
                style={{
                  minHeight: 44, display: "flex", alignItems: "center", padding: "0 12px", cursor: "pointer",
                  ...(index > 0 ? { borderTop: "1px solid var(--line-soft)" } : {}),
                  ...(adding ? { background: "#F1F0EA" } : {}),
                  ...(index === active ? { background: "var(--ink-text)", color: "var(--paper)" } : {}),
                }}
              >
                {adding ? `+ Add “${row}”` : row}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function Toggle({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      style={{ height: 36, padding: "0 16px", border: 0, borderRadius: 999, background: checked ? "var(--ink-text)" : "transparent", color: checked ? "var(--paper)" : "var(--ink-text)", fontSize: 13, cursor: "pointer" }}
    >
      {children}
    </button>
  );
}

function ProcessCard({
  processes,
  selected,
  onSelect,
  onAdd,
}: {
  processes: readonly string[];
  selected: string | null;
  onSelect: (process: string) => void;
  onAdd: (process: string) => void;
}) {
  const [query, setQuery] = useState("");
  const shown = matchingProcesses(processes, query);
  const addable = canAddProcess(processes, query);

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={cardTitle}>Process</h2>
      <label className="in" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5E5C55" strokeWidth="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
        <span className="vh">Search processes</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} style={{ border: 0, background: "transparent", fontSize: 15, outline: "none", width: "100%" }} />
      </label>
      <div role="listbox" aria-label="Processes" style={{ border: "1px solid #CFCCC2", borderRadius: 3, overflow: "hidden", fontSize: 15 }}>
        {shown.map((process, index) => {
          const on = process === selected;
          return (
            <div
              key={process}
              role="option"
              aria-selected={on}
              tabIndex={0}
              onClick={() => onSelect(process)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(process);
                }
              }}
              style={{
                height: 44, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 14px", cursor: "pointer",
                ...(index > 0 ? { borderTop: "1px solid var(--line-soft)" } : {}),
                ...(on ? { background: "var(--ink-text)", color: "var(--paper)" } : {}),
              }}
            >
              {process}
              {on ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ECECE7" strokeWidth="2" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg> : null}
            </div>
          );
        })}
        {addable ? (
          <button
            type="button"
            onClick={() => {
              onAdd(query.trim());
              setQuery("");
            }}
            style={{ width: "100%", height: 44, display: "flex", alignItems: "center", gap: 8, padding: "0 14px", border: 0, borderTop: shown.length > 0 ? "1px solid var(--line-soft)" : 0, background: "#F1F0EA", fontSize: 15, color: "var(--ink)", cursor: "pointer", textAlign: "left" }}
          >
            + Add “{query.trim()}” as a process
          </button>
        ) : null}
      </div>
    </div>
  );
}
