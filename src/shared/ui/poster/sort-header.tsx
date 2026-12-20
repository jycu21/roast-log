import type { Sort } from "../../lib/table-sort";

/** A header that sorts its column. With no sort, the default column shows the ↓ of the default order. */
export function SortHeader<C extends string>({ column, sort, onSort, defaultColumn, align }: {
  column: C; sort: Sort<C>; onSort: () => void; defaultColumn: C; align?: "right" | "center";
}) {
  const arrow = sort === null ? (column === defaultColumn ? " ↓" : "") : sort.column === column ? (sort.direction === "asc" ? " ↑" : " ↓") : "";
  const ariaSort = sort?.column === column ? (sort.direction === "asc" ? "ascending" : "descending") : sort === null && column === defaultColumn ? "descending" : undefined;
  return (
    <th className="th" scope="col" aria-sort={ariaSort} style={align === undefined ? undefined : { textAlign: align }}>
      <button type="button" onClick={onSort} style={{ border: 0, background: "transparent", padding: 0, font: "inherit", color: "inherit", letterSpacing: "inherit", textTransform: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
        {column}{arrow}
      </button>
    </th>
  );
}
