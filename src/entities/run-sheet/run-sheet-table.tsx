import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { PHONE, useMediaQuery } from "../../shared/ui/use-media-query";
import { DragStep, useStepDrops } from "./step-drag";
import {
  formatSheetTime,
  dropRow,
  insertIndex,
  milestoneTag,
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
  stageNote,
  catalogue = false,
  newRow,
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
  /** A label under the stage, such as "Not in plan". */
  stageNote?: (row: T) => ReactNode;
  /** The plan and roast style: heavy rules and bold stage names. */
  catalogue?: boolean;
  /** A new step at `time`, for sheets whose rows carry more than a run sheet row (the as-roasted Why). */
  newRow?: (time: SheetTime) => T;
}) {
  const phone = useMediaQuery(PHONE);
  const sheet = useId();
  useStepDrops(sheet, (from, onto, edge) => {
    const next = dropRow(rows, from, onto, edge);
    if (next !== rows) onChange?.([...next]);
  });
  // On a phone the inputs always show their underline: there is no hover to find them by.
  const look = phone ? "edit" : variant;
  const style = inputStyle(look);
  const inputClass = look === "plain" ? "cell-in" : undefined;
  const rowHeight = 44;
  const diffOf = (rowId: string) => diffs?.find((d) => d.row.id === rowId);
  // A step added with Add step waits here, off the sheet, until its time is typed; then it goes where its time puts it.
  const [draft, setDraft] = useState<T | null>(null);
  const NEW = -1;
  const update = (index: number, patch: Partial<T>) => {
    if (index === NEW) return setDraft((was) => (was === null ? null : { ...was, ...patch }));
    onChange?.(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  };
  const addStep = () => {
    const start: SheetTime = { kind: "CLOCK", seconds: 0 };
    setDraft(newRow ? newRow(start) : (blankRow(columns, start) as T));
  };
  const place = (time: SheetTime) => {
    if (draft === null || !onChange) return;
    const at = insertIndex(rows, time);
    onChange([...rows.slice(0, at), { ...draft, time }, ...rows.slice(at)]);
    setDraft(null);
  };

  const tag = (row: T) => {
    const text = milestoneTag(row);
    return text === null ? null : <span className="lbl" style={{ display: "block", fontSize: 9, lineHeight: 1.2, color: "var(--ink)" }}>◆ {text}</span>;
  };

  const time = (row: T, index: number) => {
    if (index === NEW) return <NewTime onCommit={place} style={{ ...inputStyle("edit"), fontWeight: 600 }} />;
    const timeWas = diffOf(row.id)?.timeWas ?? null;
    return onChange ? (
      <Changed was={timeWas === null ? null : formatSheetTime(timeWas)} align="flex-start" stack={phone}>
        <DraftInput
          label={timeWas === null ? "Time" : `Time, changed from ${formatSheetTime(timeWas)}`}
          value={row.time}
          format={formatSheetTime}
          parse={parseTime}
          onCommit={(next) => update(index, { time: next } as Partial<T>)}
          style={timeWas === null ? { ...style, fontWeight: 600 } : { ...style, ...changedStyle, width: phone ? "100%" : 78, ...(phone ? { height: 26 } : {}) }}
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
      <input aria-label="Watch for" placeholder={phone ? "Watch for" : undefined} className={inputClass} value={row.watchFor} style={style}
        onChange={(event) => update(index, { watchFor: event.target.value } as Partial<T>)} />
    ) : row.watchFor;

  const setting = (row: T, index: number, column: RunSheetColumn) => {
    const diff = diffOf(row.id);
    const value = row.settings[column.id] ?? null;
    const changed = diff !== undefined && column.id in diff.settingsWas;
    const was = changed ? (diff.settingsWas[column.id] ?? null) : null;
    if (onChange)
      return (
        <Changed was={changed ? (was === null ? "—" : String(was)) : null} align="center" stack={phone}>
          <DraftInput
            label={changed ? `${column.label}, changed from ${was ?? "—"}` : column.label}
            value={value}
            format={formatSetting}
            parse={parseSetting}
            onCommit={(next) => update(index, { settings: { ...row.settings, [column.id]: next } } as Partial<T>)}
            style={changed ? { ...style, ...changedStyle, width: phone ? "100%" : 44, ...(phone ? { height: 26 } : {}) } : style}
            className={inputClass}
          />
        </Changed>
      );
    return changed ? (
      <Changed was={was === null ? "—" : String(was)} align="center" stack={phone}>
        <span className="chg" style={{ padding: "0 4px", fontWeight: 600 }}>{formatSetting(value)}</span>
      </Changed>
    ) : (
      formatSetting(value)
    );
  };

  const actions = (row: T, index: number, size: number, arrows: boolean) => {
    if (!onChange) return null;
    const name = index === NEW ? "new step" : row.stage || "step";
    const button = (label: string, glyph: string, disabled: boolean, act: () => void) => (
      <button type="button" aria-label={label} disabled={disabled} onClick={act}
        style={{ width: size, height: 44, border: 0, background: "transparent", cursor: disabled ? "default" : "pointer", fontSize: glyph === "×" ? 20 : 16, color: "var(--muted)", opacity: disabled ? 0.3 : 1, padding: 0 }}>
        {glyph}
      </button>
    );
    return (
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        {arrows && index !== NEW ? button(`Move ${name} up`, "↑", index === 0, () => onChange([...moveRow(rows, index, -1)])) : null}
        {arrows && index !== NEW ? button(`Move ${name} down`, "↓", index === rows.length - 1, () => onChange([...moveRow(rows, index, 1)])) : null}
        {button(`Remove ${name}`, "×", false, () => (index === NEW ? setDraft(null) : onChange(rows.filter((_, at) => at !== index))))}
      </div>
    );
  };

  /** A row that drags by its grip while the sheet is editable, else a plain one. */
  const step = (as: "tr" | "li", row: T, index: number, style: CSSProperties, content: (grip: ReactNode) => ReactNode) => {
    if (!onChange || index === NEW) {
      const Tag = as;
      return <Tag key={row.id} style={style}>{content(index === NEW ? <span style={{ width: 28, flexShrink: 0 }} /> : null)}</Tag>;
    }
    return (
      <DragStep key={row.id} as={as} sheet={sheet} index={index} label={[formatSheetTime(row.time), row.stage].filter(Boolean).join(" · ")} style={style}>
        {content}
      </DragStep>
    );
  };

  const listed: [T, number][] = [...rows.map((row, index) => [row, index] as [T, number]), ...(draft === null ? [] : [[draft, NEW] as [T, number]])];
  const footer = onChange ? (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <button type="button" className="btn2" style={{ height: 44 }} disabled={draft !== null} onClick={addStep}>Add step</button>
      <span style={{ fontSize: 13, color: draft === null ? "var(--muted)" : "var(--ink)" }}>
        {draft === null ? "Leave blank to hold the previous setting." : "Type the new step's time to put it on the sheet."}
      </span>
    </div>
  ) : null;

  if (phone) {
    // Two lines a step: grip, time, stage and remove; then the settings and Watch for. The control names show once, above.
    const rule = catalogue ? "2px solid var(--ink)" : "1px solid var(--ink-text)";
    const indent = onChange ? 28 : 0;
    const cell: CSSProperties = { flex: "0 0 52px", minWidth: 0, textAlign: "center" };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
        <div aria-hidden="true" style={{ display: "flex", gap: 8, paddingLeft: indent, paddingBottom: 6 }}>
          {columns.map((column) => (
            <span key={column.id} className="lbl" style={{ ...cell, fontSize: 10, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{columnHeader(column)}</span>
          ))}
          {watchFor ? <span className="lbl" style={{ fontSize: 10, paddingLeft: 2 }}>Watch for</span> : null}
        </div>
        <ol aria-label="Run sheet" style={{ listStyle: "none", margin: 0, padding: 0, borderTop: rule, borderBottom: listed.length > 0 ? rule : undefined }}>
          {listed.map(([row, index], at) =>
            step("li", row, index, { padding: "2px 0 8px", borderTop: at === 0 ? undefined : "1px solid var(--line)" }, (grip) => (<>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {grip}
                <div style={{ flex: "0 0 64px", minWidth: 0 }}>{time(row, index)}{tag(row)}</div>
                <div style={{ flex: "1 1 auto", minWidth: 0 }}>{stage(row, index)}{stageNote?.(row)}</div>
                {actions(row, index, 34, false)}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 8px", paddingLeft: indent }}>
                {columns.map((column) => (
                  <div key={column.id} style={{ ...cell, fontSize: 15 }}>{setting(row, index, column)}</div>
                ))}
                {watchFor ? <div style={{ flex: "1 1 96px", minWidth: 0, fontSize: 14 }}>{watch(row, index)}</div> : null}
              </div>
            </>)),
          )}
        </ol>
        </div>
        {footer}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
    <div style={{ overflowX: "auto" }}>
      <table className={catalogue ? "cat" : undefined} style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
        <thead>
          <tr>
            {onChange ? <th className="th" style={{ width: 28, padding: 0 }}><span className="vh">Drag</span></th> : null}
            <th className="th" style={{ width: timeWidth }}>Time</th>
            <th className="th" style={stageWidth === "auto" ? undefined : { width: stageWidth }}>Stage</th>
            {watchFor ? <th className="th">Watch for</th> : null}
            {columns.map((column) => (
              <th key={column.id} className="th" style={{ width: settingWidth, textAlign: "center" }}>
                {columnHeader(column)}
              </th>
            ))}
            {onChange ? <th className="th" style={{ width: 96, padding: 0 }}><span className="vh">Move or remove</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {listed.map(([row, index], at) => (
            step("tr", row, index, at === listed.length - 1 ? {} : { borderBottom: "1px solid var(--line)" }, (grip) => (<>
              {grip === null ? null : <td className="td" style={{ height: rowHeight, padding: 0 }}>{grip}</td>}
              <td className="td" style={{ height: rowHeight }}>{time(row, index)}{tag(row)}</td>
              <td className="td stage" style={{ height: rowHeight }}>{stage(row, index)}{stageNote?.(row)}</td>
              {watchFor ? <td className="td" style={{ height: rowHeight }}>{watch(row, index)}</td> : null}
              {columns.map((column) => (
                <td key={column.id} className="td" style={{ height: rowHeight, textAlign: "center" }}>{setting(row, index, column)}</td>
              ))}
              {onChange ? <td className="td" style={{ height: rowHeight, padding: 0 }}>{actions(row, index, 32, true)}</td> : null}
            </>))
          ))}
        </tbody>
      </table>
    </div>
    {footer}
    </div>
  );
}

/** The time of a step not yet on the sheet: blank until typed, and placed once it reads as a time. */
function NewTime({ onCommit, style }: { onCommit: (time: SheetTime) => void; style: CSSProperties }) {
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const commit = () => {
    if (text.trim() === "") return;
    const time = parseSheetTime(text);
    if (time === null) return setInvalid(true);
    onCommit(time);
  };
  return (
    <input aria-label="Time" placeholder="Time" autoFocus value={text} aria-invalid={invalid || undefined}
      onChange={(event) => { setText(event.target.value); setInvalid(false); }}
      onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") commit(); }}
      style={invalid ? { ...style, borderBottomColor: "var(--error)" } : style} />
  );
}

/** The old value struck through, then the new one: side by side, or stacked where the cell is narrow. */
function Changed({ was, align, stack = false, children }: { was: string | null; align: "flex-start" | "center"; stack?: boolean; children: ReactNode }) {
  if (was === null) return <>{children}</>;
  if (stack)
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: align, lineHeight: 1.1 }}>
        <span style={{ ...wasStyle, fontSize: 11 }}>{was}</span>
        {children}
      </div>
    );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: align }}>
      <span style={wasStyle}>{was}</span>
      <span aria-hidden="true">→</span>
      {children}
    </div>
  );
}
