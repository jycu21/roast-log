import type { CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import type { RoastRecord } from "../../../shared/api/contracts";
import { BLANK } from "../../../entities/roast-log/display";
import { formatClock } from "../../../entities/run-sheet/run-sheet";
import { TARGET_MOMENTS, againstTarget, momentTimes, rangeText, relatedPairs } from "../../../entities/run-sheet/targets";

const cell: CSSProperties = { padding: "10px 8px", fontSize: 14, borderTop: "1px solid var(--line)" };

/** The roast against the targets of the plan it ran. Nothing when the plan set none. */
export function TargetVsActual({ roast }: { roast: RoastRecord }) {
  const targets = roast.planTargets ?? null;
  const limit = roast.sheet?.maxDropC ?? null;
  if (targets === null && limit === null) return null;
  const actual = momentTimes(roast);
  const drop = roast.dropTempC;
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Target vs actual</h2>
      <div style={{ overflowX: "auto" }}>
        <table aria-label="Target vs actual" style={{ width: "100%", minWidth: 420, borderCollapse: "collapse" }}>
          <thead><tr>{["Moment", "Target", "Actual", "Result"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {TARGET_MOMENTS.map(([key, label]) => {
              const range = targets?.[key];
              const value = actual[key];
              const result = range ? againstTarget(range, value) : null;
              return (
                <tr key={key}>
                  <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 600 }}>{label}</th>
                  <td style={{ ...cell, color: range ? undefined : "var(--muted)" }}>{range ? rangeText(range) : "No target"}</td>
                  <td style={cell}>{value === null ? BLANK : formatClock(value)}</td>
                  <td style={{ ...cell, fontWeight: result && result !== "Inside" ? 600 : undefined }}>{result ?? ""}</td>
                </tr>
              );
            })}
            {limit !== null && (
              <tr>
                <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 600 }}>Drop BT</th>
                <td style={cell}>≤ {limit} °C</td>
                <td style={cell}>{drop === null ? BLANK : `${drop} °C`}</td>
                <td style={{ ...cell, fontWeight: drop !== null && drop > limit ? 600 : undefined }}>
                  {drop === null ? "Not recorded" : drop > limit ? `${drop - limit} °C over` : "Inside"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The roasts just before and after this one of the same coffee and size, and what moved between them. */
export function RelatedRoasts({ roast, near }: { roast: RoastRecord; near: readonly RoastRecord[] }) {
  const pairs = relatedPairs(roast, [roast, ...near]);
  if (pairs.length === 0) return null;
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Related roasts</h2>
      <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>Same coffee and batch size, one roast apart.</p>
      <ul aria-label="Related roasts" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {pairs.map(({ from, to, change, moved }) => (
          <li key={`${from.id}-${to.id}`} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "12px 0", borderTop: "1px solid var(--line)" }}>
            <span style={{ fontWeight: 600 }}>
              {from.id === roast.id ? from.number : <Link to="/roasts/$roastId" params={{ roastId: from.id }}>{from.number}</Link>}
              {" → "}
              {to.id === roast.id ? to.number : <Link to="/roasts/$roastId" params={{ roastId: to.id }}>{to.number}</Link>}
            </span>
            <span style={{ fontSize: 14 }}>{change}</span>
            <span style={{ fontSize: 14, color: "var(--muted)" }}>{moved}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
