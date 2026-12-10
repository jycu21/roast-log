import { Link } from "@tanstack/react-router";
import type { RoastSummary } from "../../../shared/api/contracts";
import { api } from "../../../shared/api/client";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { LoadFailed, PageBand, h2Style, helperStyle } from "../../../shared/ui/poster/page";
import { BLANK, scoreText, shortDay } from "../../../entities/roast-log/display";
import { restDays } from "../../../entities/roast-log/maths";
import { cuppingList } from "../lib/cupping-list";

export const cuppingListResource = { key: "cupping-list", load: () => api.roastRecords() } satisfies ResourceSpec<unknown>;

const COLUMNS = [["Roast", "12%", ""], ["Lot", "24%", ""], ["Roasted", "13%", "wide-only"], ["Roaster", "19%", "wide-only"], ["Rest", "9%", ""], ["Score", "10%", ""], ["", "", "wide-only"]] as const;

const today = () => new Date().toISOString().slice(0, 10);

/** The Cupping section: pick the roast to cup, so you always know which one you are scoring. */
export function CuppingListPage() {
  const { resource, reload } = useResource(cuppingListResource.load, cuppingListResource.key);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const { waiting, cupped } = cuppingList(resource.data);
  return (
    <>
      <PageBand title="Cupping" note={`${waiting.length} to cup`} />
      <RoastTable title="To cup" roasts={waiting} empty="Every roast is cupped." action="Cup" />
      <RoastTable title="Cupped" roasts={cupped} empty="Nothing cupped yet." action="Open" />
    </>
  );
}

function RoastTable({ title, roasts, empty, action }: { title: string; roasts: readonly RoastSummary[]; empty: string; action: string }) {
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={h2Style}>{title}</h2>
      {roasts.length === 0 ? <p style={helperStyle}>{empty}</p> : (
        <div style={{ overflowX: "auto" }}>
          <table className="list-table" style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", tableLayout: "fixed" }}>
            <colgroup>{COLUMNS.map(([h, width, only]) => <col key={h} className={only || undefined} style={width === "" ? undefined : { width }} />)}</colgroup>
            <thead>
              <tr>
                {COLUMNS.map(([h, , only]) => <th key={h} className={`th ${only}`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {roasts.map((roast) => {
                const rest = restDays(roast.roastDate, roast.cuppedOn ?? today());
                return (
                  <tr key={roast.id} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td className="td" style={{ fontWeight: 600 }}>
                      <Link to="/roasts/$roastId/cupping" params={{ roastId: roast.id }} style={{ color: "inherit", textDecoration: "none" }}>{roast.number}</Link>
                    </td>
                    <td className="td" style={{ fontWeight: 500 }}>{roast.lotTitle}</td>
                    <td className="td wide-only">{shortDay(roast.roastDate)}</td>
                    <td className="td wide-only">{roast.roasterName ?? BLANK}</td>
                    <td className="td">{rest === null ? BLANK : `${rest} d`}</td>
                    <td className="td">{scoreText(roast.score)}</td>
                    <td className="td wide-only" style={{ textAlign: "right" }}>
                      <Link to="/roasts/$roastId/cupping" params={{ roastId: roast.id }} className="btn2" aria-label={`${action} ${roast.number}`}>{action}</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
