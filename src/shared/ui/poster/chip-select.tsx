import type { CSSProperties } from "react";

/** A filter chip that opens the browser's own picker. It reads as picked once it holds a value. */
export function ChipSelect({ label, value, options, onChange, picked = value !== "" }: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
  picked?: boolean;
}) {
  const text = options.find(([v]) => v === value)?.[1] ?? "Any";
  return (
    <span className="chip" style={{ ...chipBox, position: "relative", ...(picked ? pickedChip : {}) }}>
      {label} · {text}
      {/* The select is invisible, over the chip. Its 16px stops a phone zooming in when it is tapped. */}
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}
        style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer", width: "100%", fontSize: 16 }}>
        {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </span>
  );
}

const pickedChip: CSSProperties = { background: "var(--ink-text)", color: "var(--paper)" };
/** A chip that is not a button needs the button's centring. */
const chipBox: CSSProperties = { display: "inline-flex", alignItems: "center", boxSizing: "border-box", alignSelf: "flex-start" };
