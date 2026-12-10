import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { Sort } from "../../../shared/lib/table-sort";
import { nextSort } from "../../../shared/lib/table-sort";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { LoadFailed, PageBand } from "../../../shared/ui/poster/page";
import { EmptyBox, SearchPill } from "../../../shared/ui/poster/list-parts";
import { SortHeader } from "../../../shared/ui/poster/sort-header";
import { BLANK, lotTitle, scoreText, shortDay } from "../../../entities/roast-log/display";
import {
  COLUMNS, STOCK_SQUARES, TABS, inTab, lotCount, lotRows, lotsLabel, matches, noneText, sortLots, stockText,
  type Column, type LotRow, type Tab,
} from "../lib/lot-list";

export const lotListResource = {
  key: "lot-list",
  load: async () => {
    const [{ lots }, roasts] = await Promise.all([api.greenLots(), api.roastRecords()]);
    return lotRows(lots, roasts);
  },
} satisfies ResourceSpec<unknown>;

const RIGHT: readonly Column[] = ["Roasts", "Best SCA"];

/** Green lots: every lot with its stock, roasts and best cupping. */
export function LotListPage() {
  const { resource, reload } = useResource(lotListResource.load, lotListResource.key);
  const [tab, setTab] = useState<Tab>("In stock");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort<Column>>(null);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const all = resource.data;
  const addLot = (
    <Link to="/green-lots/new" className="btn">Add green lot <span aria-hidden="true" style={{ fontSize: 20, marginLeft: 10 }}>↘</span></Link>
  );

  if (all.length === 0)
    return (
      <div className="list-page" style={{ display: "contents" }}>
        <PageBand title="Green lots" below="No lots yet" gap={8} actions={addLot} />
        <EmptyBox heading="Add your first green lot" body="Every roast comes from a lot. Add one to track its stock and plan roasts from it."
          action={<Link to="/green-lots/new" className="btn" style={{ alignSelf: "flex-start" }}>Add green lot</Link>} />
      </div>
    );

  const rows = sortLots(all.filter((row) => inTab(row, tab) && matches(row, query)), sort);
  return (
    <div className="list-page" style={{ display: "contents" }}>
      <PageBand title="Green lots" below={lotsLabel(all)} gap={8} actions={addLot} />
      <section aria-label="Green lots" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="chip-row" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          {TABS.map((name) => {
            const on = tab === name;
            return (
              <button key={name} type="button" className="chip" aria-pressed={on} onClick={() => setTab(name)}
                style={on ? { background: "var(--ink-text)", color: "var(--paper)" } : undefined}>
                {name} · {all.filter((row) => inTab(row, name)).length}
              </button>
            );
          })}
          <SearchPill label="Search lots" placeholder="Lot, origin or process" value={query} onChange={setQuery} />
        </div>
        <div className="list-scroll" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 860, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {COLUMNS.map((column) => (
                  <SortHeader key={column} column={column} sort={sort} defaultColumn="Last roasted" align={RIGHT.includes(column) ? "right" : undefined}
                    onSort={() => setSort(nextSort(sort, column))} />
                ))}
              </tr>
            </thead>
            <tbody>{rows.map((row) => <LotTableRow key={row.lot.id} row={row} />)}</tbody>
          </table>
          {rows.length === 0 ? (
            <div style={{ padding: "40px 0", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 14, borderBottom: "1px solid var(--line)" }}>
              <span style={{ fontSize: 20, fontWeight: 500 }}>{noneText(query, tab)}</span>
              {query.trim() === "" ? null : <button type="button" className="chip" onClick={() => setQuery("")}>Clear search</button>}
            </div>
          ) : null}
        </div>
        {rows.length === 0 ? null : <span style={{ fontSize: 13, color: "var(--muted)" }}>{lotCount(rows.length)}</span>}
      </section>
    </div>
  );
}

function LotTableRow({ row }: { row: LotRow }) {
  const { lot, stock } = row;
  const used = stock.kind === "used";
  const sub = [lot.origin, lot.process].filter((part): part is string => part !== null && part !== "").join(" · ");
  return (
    <tr style={{ borderBottom: "1px solid var(--line)", color: used ? "var(--muted)" : "var(--ink-text)" }}>
      <td className="td" style={{ height: 64 }}>
        <Link to="/green-lots/$lotId" params={{ lotId: lot.id }} style={{ display: "flex", flexDirection: "column", gap: 3, color: "inherit", textDecoration: "none" }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{lotTitle(lot)}</span>
          {sub === "" ? null : <span style={{ fontSize: 13, color: "var(--muted)" }}>{sub}</span>}
        </Link>
      </td>
      <td className="td">{lot.cropYear ?? BLANK}</td>
      <td className="td">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {stock.kind === "left" ? (
            <span aria-hidden="true" style={{ display: "grid", gridTemplateColumns: `repeat(${STOCK_SQUARES},10px)`, borderLeft: "1px solid var(--green)", borderTop: "1px solid var(--green)" }}>
              {Array.from({ length: STOCK_SQUARES }, (_, i) => (
                <span key={i} style={{ height: 10, borderRight: "1px solid var(--green)", borderBottom: "1px solid var(--green)", background: i < stock.filled ? "var(--green-light)" : "transparent" }} />
              ))}
            </span>
          ) : null}
          <span>{stockText(stock)}</span>
        </div>
      </td>
      <td className="td" style={{ textAlign: "right" }}>{row.roasts}</td>
      <td className="td" style={{ textAlign: "right", fontWeight: 600 }}>{scoreText(row.bestScore)}</td>
      <td className="td">{row.lastRoasted === null ? "Not roasted yet" : shortDay(row.lastRoasted)}</td>
    </tr>
  );
}
