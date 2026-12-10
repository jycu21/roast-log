import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  formatSheetTime,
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
 * neon; that is the only use of neon.
 */
export function RunSheetTable({
  columns,
  rows,
  onChange,
  diffs,
  variant = "edit",
  timeWidth = 150,
  stageWidth = 150,
  settingWidth = 96,
}: {
  columns: readonly RunSheetColumn[];
  rows: readonly RunSheetRow[];
  onChange?: (rows: RunSheetRow[]) => void;
  diffs?: readonly RowDiff[];
  variant?: "plain" | "edit";
  timeWidth?: number;
  stageWidth?: number;
  settingWidth?: number;
}) {
  const style = inputStyle(variant);
  const rowHeight = variant === "edit" ? 52 : 48;
  const diffOf = (rowId: string) => diffs?.find((d) => d.row.id === rowId);
  const update = (index: number, patch: Partial<RunSheetRow>) =>
    onChange?.(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th className="th" style={{ width: timeWidth }}>Time</th>
            <th className="th" style={{ width: stageWidth }}>Stage</th>
            <th className="th">Watch for</th>
            {columns.map((column) => (
              <th key={column.id} className="th" style={{ width: settingWidth, textAlign: "center" }}>
                {columnHeader(column)}
              </th>
            ))}
            {onChange ? <th className="th" style={{ width: 52 }}><span className="vh">Remove</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const diff = diffOf(row.id);
            const timeWas = diff?.timeWas ?? null;
            const last = index === rows.length - 1;
            return (
              <tr key={row.id} style={last ? undefined : { borderBottom: "1px solid var(--line)" }}>
                <td className="td" style={{ height: rowHeight }}>
                  {onChange ? (
                    <Changed was={timeWas === null ? null : formatSheetTime(timeWas)} align="flex-start">
                      <DraftInput
                        label={timeWas === null ? "Time" : `Time, changed from ${formatSheetTime(timeWas)}`}
                        value={row.time}
                        format={formatSheetTime}
                        parse={parseTime}
                        onCommit={(time) => update(index, { time })}
                        style={timeWas === null ? { ...style, fontWeight: 600 } : { ...style, ...changedStyle, width: 78 }}
                        className={variant === "plain" ? "cell-in" : undefined}
                      />
                    </Changed>
                  ) : (
                    <span style={{ fontWeight: 600 }}>{formatSheetTime(row.time)}</span>
                  )}
                </td>
                <td className="td" style={{ height: rowHeight }}>
                  {onChange ? (
                    <input aria-label="Stage" className={variant === "plain" ? "cell-in" : undefined} value={row.stage} style={style}
                      onChange={(event) => update(index, { stage: event.target.value })} />
                  ) : row.stage}
                </td>
                <td className="td" style={{ height: rowHeight }}>
                  {onChange ? (
                    <input aria-label="Watch for" className={variant === "plain" ? "cell-in" : undefined} value={row.watchFor} style={style}
                      onChange={(event) => update(index, { watchFor: event.target.value })} />
                  ) : row.watchFor}
                </td>
                {columns.map((column) => {
                  const value = row.settings[column.id] ?? null;
                  const changed = diff !== undefined && column.id in diff.settingsWas;
                  const was = changed ? (diff.settingsWas[column.id] ?? null) : null;
                  return (
                    <td key={column.id} className="td" style={{ height: rowHeight, textAlign: "center" }}>
                      {onChange ? (
                        <Changed was={changed ? (was === null ? "—" : String(was)) : null} align="center">
                          <DraftInput
                            label={changed ? `${column.label}, changed from ${was ?? "—"}` : column.label}
                            value={value}
                            format={formatSetting}
                            parse={parseSetting}
                            onCommit={(next) => update(index, { settings: { ...row.settings, [column.id]: next } })}
                            style={changed ? { ...style, ...changedStyle, width: 44 } : style}
                            className={variant === "plain" ? "cell-in" : undefined}
                          />
                        </Changed>
                      ) : changed ? (
                        <Changed was={was === null ? "—" : String(was)} align="center">
                          <span className="chg" style={{ padding: "0 4px", fontWeight: 600 }}>{formatSetting(value)}</span>
                        </Changed>
                      ) : (
                        formatSetting(value)
                      )}
                    </td>
                  );
                })}
                {onChange ? (
                  <td className="td" style={{ height: rowHeight }}>
                    <button
                      type="button"
                      aria-label={`Remove ${row.stage || "step"}`}
                      onClick={() => onChange(rows.filter((_, at) => at !== index))}
                      style={{ width: 44, height: 44, border: 0, background: "transparent", cursor: "pointer", fontSize: 20, color: "var(--muted)" }}
                    >
                      ×
                    </button>
                  </td>
                ) : null}
              </tr>
            );
          })}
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
