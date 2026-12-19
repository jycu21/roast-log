import type { CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { RoastSummary } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { LoadFailed, PageBand } from "../../../shared/ui/poster/page";
import { useCanEdit } from "../../../shared/session/can-edit";
import { evidenceCounts, real } from "../../../entities/run-sheet/trial";

export const comparisonDataResource = { key: "comparison-data", load: api.roastRecords } satisfies ResourceSpec<RoastSummary[]>;

export function ComparisonDataPage() {
  const { resource, reload } = useResource(comparisonDataResource.load, comparisonDataResource.key);
  const { current } = useCurrentRoaster();
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  // A roast logged without a roaster counts under every roaster, as on the roast log.
  const roasts = resource.data.filter((r) => current === null || r.roasterId === null || r.roasterId === current.id);
  return <ComparisonData roasts={roasts} />;
}

function ComparisonData({ roasts }: { roasts: readonly RoastSummary[] }) {
  const canEdit = useCanEdit();
  const finished = roasts.filter(real);
  const counts = evidenceCounts(finished);
  const lots = new Set(finished.map((r) => r.lotId)).size;
  const sessions = new Set(finished.map((r) => r.evidence?.session?.id).filter(Boolean)).size;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <>
      <PageBand
        above={<Link to="/" className="lbl">Roast log /</Link>}
        title="Comparison data"
        below={[plural(finished.length, "finished roast", "finished roasts"), plural(lots, "lot", "lots"), plural(sessions, "session", "sessions")].join(" · ")}
      />
      <p style={{ margin: 0, fontSize: 14, maxWidth: 720 }}>
        Roasts are only compared on numbers marked Exact. Each row shows the roasts still missing that number.
      </p>
      <div className="card" style={{ minWidth: 0, overflowX: "auto" }}>
        <table aria-label="Comparison data" style={{ width: "100%", minWidth: 640, borderCollapse: "collapse" }}>
          <thead><tr>{["Number", "Exact on", "Missing on"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>{counts.map(([name, count, hint, missing]) => (
            <tr key={name} style={{ borderBottom: "1px solid var(--line)", verticalAlign: "top" }}>
              <th scope="row" style={{ ...cell, textAlign: "left" }}>
                <span style={{ display: "block", fontWeight: 600 }}>{name}</span>
                <span style={{ display: "block", fontSize: 13, fontWeight: 400, color: "var(--muted)" }}>{hint.endsWith(".") ? hint : `${hint}.`}</span>
              </th>
              <td style={{ ...cell, whiteSpace: "nowrap" }}>{count.n} of {finished.length}{count.lots > 0 ? ` · ${plural(count.lots, "lot", "lots")}` : ""}</td>
              <td style={cell}>
                {missing.length === 0 ? "None"
                  : missing.length === finished.length && name === "Cupping scores" ? <Link to="/cupping">All {finished.length} · go to Cupping</Link>
                  : missing.length === finished.length && missing.length > 3 ? `All ${finished.length} roasts`
                  : <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{missing.map((r) => (
                      <Link key={r.id} to={canEdit ? "/roasts/$roastId/record" : "/roasts/$roastId"} params={{ roastId: r.id }} className="chip"
                        style={{ height: 28, padding: "0 10px", display: "inline-flex", alignItems: "center", fontSize: 13 }}>{r.number}</Link>
                    ))}</span>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {sessions === 0 && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
        No sessions set yet. Set one under Session on Finish details to compare batches roasted on the same day.
      </p>}
    </>
  );
}

const cell: CSSProperties = { padding: "12px 8px", fontSize: 14 };
