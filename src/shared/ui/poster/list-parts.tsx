import type { ReactNode } from "react";
import { SearchIcon } from "./icons";

/** The pill search box at the end of a chip row. */
export function SearchPill({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="search-pill" style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 12px", borderRadius: 999, background: "var(--card)", minWidth: 220, boxSizing: "border-box" }}>
      <SearchIcon size={16} stroke="#5E5C55" weight={1.8} />
      <span className="vh">{label}</span>
      <input type="search" placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)}
        style={{ border: 0, background: "transparent", outline: "none", fontSize: 14, width: "100%", fontFamily: "inherit", color: "var(--ink-text)" }} />
    </label>
  );
}

/** A dashed box for a list with nothing in it yet. */
export function EmptyBox({ heading, body, action }: { heading: string; body?: string; action?: ReactNode }) {
  return (
    <div style={{ border: "1px dashed #8A877E", padding: "36px 32px", display: "flex", flexDirection: "column", gap: 10 }}>
      <span style={{ fontSize: 24, fontWeight: 500, letterSpacing: "-.02em" }}>{heading}</span>
      {body === undefined ? null : <span style={{ fontSize: 15, color: "var(--muted)", maxWidth: 520 }}>{body}</span>}
      {action}
    </div>
  );
}

/** Days of rest in a ring. */
export function RestedBadge({ days }: { days: number | null }) {
  return (
    <span aria-label={days === null ? undefined : `Rested ${days} days`}
      style={{ width: 36, height: 36, flexShrink: 0, boxSizing: "border-box", border: "1.5px solid rgba(22,21,18,.45)", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 500 }}>
      {days === null ? "—" : `${days}d`}
    </span>
  );
}

/** A section heading with its count raised beside it. */
export function CountHeading({ title, count }: { title: string; count?: number }) {
  return (
    <h2 style={{ margin: 0, fontSize: 26, fontWeight: 500, letterSpacing: "-.02em" }}>
      {title}{count === undefined ? null : <> <sup style={{ fontSize: 13 }}>{count}</sup></>}
    </h2>
  );
}
