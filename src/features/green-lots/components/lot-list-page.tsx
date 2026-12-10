import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { LoadFailed, PageBand, helperStyle } from "../../../shared/ui/poster/page";
import { BLANK, formatDay, kgText, lotTitle } from "../../../entities/roast-log/display";

export const lotListResource = { key: "lot-list", load: api.greenLots } satisfies ResourceSpec<unknown>;

const COLUMNS = [["Lot", "28%", ""], ["Origin", "16%", ""], ["Process", "14%", "wide-only"], ["Received", "16%", "wide-only"], ["Stock", "12%", ""], ["", "", "wide-only"]] as const;

/** The Green lots section: every lot, newest first, so you pick the one you mean. */
export function LotListPage() {
  const { resource, reload } = useResource(lotListResource.load, lotListResource.key);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const { lots } = resource.data;
  return (
    <>
      <PageBand
        title="Green lots"
        note={`${lots.length} ${lots.length === 1 ? "lot" : "lots"}`}
        actions={<Link to="/green-lots/new" className="btn">Add green lot</Link>}
      />
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {lots.length === 0 ? <p style={helperStyle}>No lots yet.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table className="list-table" style={{ width: "100%", minWidth: 620, borderCollapse: "collapse", tableLayout: "fixed" }}>
              <colgroup>{COLUMNS.map(([h, width, only]) => <col key={h} className={only || undefined} style={width === "" ? undefined : { width }} />)}</colgroup>
              <thead>
                <tr>{COLUMNS.map(([h, , only]) => <th key={h} className={`th ${only}`}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {lots.map((lot) => (
                  <tr key={lot.id} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td className="td" style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }} title={lot.name}>
                      <Link to="/green-lots/$lotId" params={{ lotId: lot.id }} style={{ color: "inherit", textDecoration: "none" }}>{lotTitle(lot)}</Link>
                    </td>
                    <td className="td">{lot.origin ?? BLANK}</td>
                    <td className="td wide-only">{lot.process ?? BLANK}</td>
                    <td className="td wide-only">{lot.receivedDate === null ? BLANK : formatDay(lot.receivedDate)}</td>
                    <td className="td">{lot.stockGrams === null ? BLANK : `${kgText(lot.stockGrams)} kg`}</td>
                    <td className="td wide-only" style={{ textAlign: "right" }}>
                      <Link to="/green-lots/$lotId" params={{ lotId: lot.id }} className="btn2" aria-label={`Open ${lotTitle(lot)}`}>Open</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
