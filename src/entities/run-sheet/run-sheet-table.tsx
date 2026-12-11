import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { PHONE, useMediaQuery } from "../../shared/ui/use-media-query";
import {
  formatSheetTime,
  moveRow,
  parseSheetTime,
  type RowDiff,
  type RunSheetControl,
  type RunSheetRow,
  type SheetTime,
} from "./run-sheet";

/** A control as a run sheet column: the unit shows unless it is a bare level. */
export interface RunSheetColumn extends RunSheetControl {
  unit: string;
}

export const columnsOf = (controls: readonly { id: string; name: string; unit: string }[]): RunSheetColumn[] =>
  controls.map((c) => ({ id: c.id, label: c.name, unit: c.unit }));

/** A column after the settings, such as the as-roasted sheet's Why. */
export interface ExtraColumn<T> {
  header: string;
  width?: number;
  cell: (row: T, index: number, update: (patch: Partial<T>) => void) => ReactNode;
}

export const columnHeader = (column: RunSheetColumn): string =>
  column.unit === "" || column.unit === "level" ? column.label : `${column.label} ${column.unit}`;

const underline = "1px solid #C9C7BE";

const inputStyle = (variant: "plain" | "edit"): CSSProperties => ({
  width: "100%",
  boxSizing: "border-box",
  height: 34,
  border: 0,
  borderBottom: variant === "edit" ? underline : "1px solid transparent",
  background: "transparent",
  fontFamily: "inherit",
  fontSize: 14,
  color: "var(--ink)",
  outline: "none",
  padding: "0 2px",
  textAlign: "inherit",
});

const changedStyle: CSSProperties = { background: "var(--neon)", borderBottomColor: "var(--ink)", fontWeight: 600 };

const wasStyle: CSSProperties = { color: "#8A877E", textDecoration: "line-through", fontSize: 13 };

/** Text the person typed, kept until it parses; the row only ever holds parsed values. */
function DraftInput<T>({
  value,
  format,
  parse,
  onCommit,
  label,
  style,
  className,
}: {
  value: T;
  format: (value: T) => string;
  parse: (text: string) => { ok: true; value: T } | { ok: false };
  onCommit: (value: T) => void;
  label: string;
  style: CSSProperties;
  className?: string;
}) {
  const [text, setText] = useState(format(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText(format(value));
    setInvalid(false);
  }, [value, format]);

  const commit = () => {
    const parsed = parse(text);
    if (!parsed.ok) return setInvalid(true);
    setInvalid(false);
    if (format(parsed.value) !== format(value)) onCommit(parsed.value);
    else setText(format(value));
  };

  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={className}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      style={invalid ? { ...style, borderBottomColor: "var(--error)" } : style}
    />
  );
}

const parseTime = (text: string) => {
  const time = parseSheetTime(text);
  return time ? { ok: true as const, value: time } : { ok: false as const };
};

const formatSetting = (value: number | null) => (value === null ? "" : String(value));

const parseSetting = (text: string) => {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true as const, value: null };
  const value = Number(trimmed);
  return Number.isFinite(value) ? { ok: true as const, value } : { ok: false as const };
};

const newRowId = () => `row-${crypto.randomUUID()}`;

export const blankRow = (columns: readonly RunSheetColumn[], time: SheetTime): RunSheetRow => ({
  id: newRowId(),
  time,
  stage: "",
  watchFor: "",
  settings: Object.fromEntries(columns.map((c) => [c.id, null])),
});

/**
 * The run sheet: time, stage, what to watch for, one column per control.
 * Read-only without `onChange`. With `diffs`, a cell that differs from the
 * sheet it started from shows its old value struck through and the new one in
 * neon; that is the only use of neon. On a phone each step is a block instead
 * of a table row, so every control fits without scrolling sideways.
 */
export function RunSheetTable<T extends RunSheetRow>({
  columns,
  rows,
  onChange,
  diffs,
  variant = "edit",
  timeWidth = 88,
  stageWidth = 120,
  settingWidth = 80,
  watchFor = true,
  extra,
  timeNote,
  stageNote,
  catalogue = false,
}: {
  columns: readonly RunSheetColumn[];
  rows: readonly T[];
  onChange?: (rows: T[]) => void;
  diffs?: readonly RowDiff[];
  variant?: "plain" | "edit";
  timeWidth?: number;
  /** Omit by passing "auto" to let Stage share the free width with Watch for. */
  stageWidth?: number | "auto";
  settingWidth?: number;
  /** Show the Watch for column. */
  watchFor?: boolean;
  extra?: ExtraColumn<T>;
  /** A label beside the time, such as "milestone". */
  timeNote?: (row: T) => ReactNode;
  /** A label under the stage, such as "Not in plan". */
  stageNote?: (row: T) => ReactNode;
  /** The plan and roast style: heavy rules and bold stage names. */
  catalogue?: boolean;
}) {
  const phone = useMediaQuery(PHONE);
  // On a phone the inputs always show their underline: there is no hover to find them by.
  const look = phone ? "edit" : variant;
  const style = inputStyle(look);
  const inputClass = look === "plain" ? "cell-in" : undefined;
  const rowHeight = variant === "edit" ? 52 : 48;
  const diffOf = (rowId: string) => diffs?.find((d) => d.row.id === rowId);
  const update = (index: number, patch: Partial<T>) =>
    onChange?.(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  const time = (row: T, index: number) => {
    const timeWas = diffOf(row.id)?.timeWas ?? null;
    return onChange ? (
      <Changed was={timeWas === null ? null : formatSheetTime(timeWas)} align="flex-start">
        <DraftInput
          label={timeWas === null ? "Time" : `Time, changed from ${formatSheetTime(timeWas)}`}
          value={row.time}
          format={formatSheetTime}
          parse={parseTime}
          onCommit={(next) => update(index, { time: next } as Partial<T>)}
          style={timeWas === null ? { ...style, fontWeight: 600, ...(phone ? { width: 70 } : {}) } : { ...style, ...changedStyle, width: 78 }}
          className={inputClass}
        />
      </Changed>
    ) : (
      <span style={{ fontWeight: 600 }}>{formatSheetTime(row.time)}</span>
    );
  };

  const stage = (row: T, index: number) =>
    onChange ? (
      <input aria-label="Stage" className={inputClass} value={row.stage}
        style={phone && catalogue ? { ...style, fontWeight: 600 } : style}
        onChange={(event) => update(index, { stage: event.target.value } as Partial<T>)} />
    ) : (
      <span style={phone && catalogue ? { fontWeight: 600 } : undefined}>{row.stage}</span>
    );

  const watch = (row: T, index: number) =>
    onChange ? (
      <input aria-label="Watch for" className={inputClass} value={row.watchFor} style={style}
        onChange={(event) => update(index, { watchFor: event.target.value } as Partial<T>)} />
    ) : row.watchFor;

  const setting = (row: T, index: number, column: RunSheetColumn) => {
    const diff = diffOf(row.id);
    const value = row.settings[column.id] ?? null;
    const changed = diff !== undefined && column.id in diff.settingsWas;
    const was = changed ? (diff.settingsWas[column.id] ?? null) : null;
    if (onChange)
      return (
        <Changed was={changed ? (was === null ? "—" : String(was)) : null} align="center">
          <DraftInput
            label={changed ? `${column.label}, changed from ${was ?? "—"}` : column.label}
            value={value}
            format={formatSetting}
            parse={parseSetting}
            onCommit={(next) => update(index, { settings: { ...row.settings, [column.id]: next } } as Partial<T>)}
            style={changed ? { ...style, ...changedStyle, width: 44 } : style}
            className={inputClass}
          />
        </Changed>
      );
    return changed ? (
      <Changed was={was === null ? "—" : String(was)} align="center">
        <span className="chg" style={{ padding: "0 4px", fontWeight: 600 }}>{formatSetting(value)}</span>
      </Changed>
    ) : (
      formatSetting(value)
    );
  };

  const actions = (row: T, index: number, size: number) => {
    if (!onChange) return null;
    const name = row.stage || "step";
    const button = (label: string, glyph: string, disabled: boolean, act: () => void) => (
      <button type="button" aria-label={label} disabled={disabled} onClick={act}
        style={{ width: size, height: 44, border: 0, background: "transparent", cursor: disabled ? "default" : "pointer", fontSize: glyph === "×" ? 20 : 16, color: "var(--muted)", opacity: disabled ? 0.3 : 1, padding: 0 }}>
        {glyph}
      </button>
    );
    return (
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        {button(`Move ${name} up`, "↑", index === 0, () => onChange([...moveRow(rows, index, -1)]))}
        {button(`Move ${name} down`, "↓", index === rows.length - 1, () => onChange([...moveRow(rows, index, 1)]))}
        {button(`Remove ${name}`, "×", false, () => onChange(rows.filter((_, at) => at !== index)))}
      </div>
    );
  };

  if (phone) {
    const rule = catalogue ? "2px solid var(--ink)" : "1px solid var(--ink-text)";
    const perLine = Math.min(Math.max(columns.length, 1), 4);
    return (
      <ol aria-label="Run sheet" style={{ listStyle: "none", margin: 0, padding: 0, borderTop: rule, borderBottom: rows.length > 0 ? rule : undefined }}>
        {rows.map((row, index) => (
          <li key={row.id} style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 0 12px", borderTop: index === 0 ? undefined : "1px solid var(--line)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: "0 0 auto", minWidth: 76 }}>{time(row, index)}{timeNote?.(row)}</div>
              <div style={{ flex: "1 1 auto", minWidth: 0 }}>{stage(row, index)}{stageNote?.(row)}</div>
              {actions(row, index, 34)}
            </div>
            {columns.length === 0 ? null : (
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${perLine}, minmax(0, 1fr))`, gap: "6px 10px" }}>
                {columns.map((column) => (
                  <div key={column.id} style={{ display: "flex", flexDirection: "column", gap: 2, textAlign: "center", minWidth: 0 }}>
                    <span className="lbl" aria-hidden="true" style={{ fontSize: 10, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{columnHeader(column)}</span>
                    <div style={{ height: 34, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15 }}>{setting(row, index, column)}</div>
                  </div>
                ))}
              </div>
            )}
            {watchFor && (onChange || row.watchFor.trim() !== "") ? (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="lbl" aria-hidden="true" style={{ flex: "0 0 76px", fontSize: 10 }}>Watch for</span>
                <div style={{ flex: "1 1 auto", minWidth: 0, fontSize: 14 }}>{watch(row, index)}</div>
              </div>
            ) : null}
            {extra ? (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="lbl" aria-hidden="true" style={{ flex: "0 0 76px", fontSize: 10 }}>{extra.header}</span>
                <div style={{ flex: "1 1 auto", minWidth: 0 }}>{extra.cell(row, index, (patch) => update(index, patch))}</div>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    );
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table className={catalogue ? "cat" : undefined} style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th className="th" style={{ width: timeWidth }}>Time</th>
            <th className="th" style={stageWidth === "auto" ? undefined : { width: stageWidth }}>Stage</th>
            {watchFor ? <th className="th">Watch for</th> : null}
            {columns.map((column) => (
              <th key={column.id} className="th" style={{ width: settingWidth, textAlign: "center" }}>
                {columnHeader(column)}
              </th>
            ))}
            {extra ? <th className="th" style={extra.width === undefined ? undefined : { width: extra.width }}>{extra.header}</th> : null}
            {onChange ? <th className="th" style={{ width: 96, padding: 0 }}><span className="vh">Move or remove</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id} style={index === rows.length - 1 ? undefined : { borderBottom: "1px solid var(--line)" }}>
              <td className="td" style={{ height: rowHeight }}>{time(row, index)}{timeNote?.(row)}</td>
              <td className="td" style={{ height: rowHeight }}>{stage(row, index)}{stageNote?.(row)}</td>
              {watchFor ? <td className="td" style={{ height: rowHeight }}>{watch(row, index)}</td> : null}
              {columns.map((column) => (
                <td key={column.id} className="td" style={{ height: rowHeight, textAlign: "center" }}>{setting(row, index, column)}</td>
              ))}
              {extra ? <td className="td" style={{ height: rowHeight }}>{extra.cell(row, index, (patch) => update(index, patch))}</td> : null}
              {onChange ? <td className="td" style={{ height: rowHeight, padding: 0 }}>{actions(row, index, 32)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Changed({ was, align, children }: { was: string | null; align: "flex-start" | "center"; children: ReactNode }) {
  if (was === null) return <>{children}</>;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: align }}>
      <span style={wasStyle}>{was}</span>
      <span aria-hidden="true">→</span>
      {children}
    </div>
  );
}
