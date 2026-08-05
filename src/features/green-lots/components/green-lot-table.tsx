import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery } from "@apollo/client/react";
import {
  GreenLotListQuery,
  type GreenLotSort,
  type GreenLotSortField,
} from "../graphql/green-lots.graphql";
import {
  GREEN_LOT_SORT_FIELDS,
  type GreenLotSearch,
  type GreenLotSortParam,
} from "../schemas/green-lot-search";
import { nextSortState, sortIndicator } from "../../../shared/lib/sort-cycle";
import { PageHeader } from "../../../shared/ui/page-header";
import { RoutePending, EmptyState } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import {
  EMPTY,
  formatBatch,
  formatDayMonth,
  formatScore,
} from "../../../shared/lib/format";
import { formatGrams } from "../../../entities/measurement";
import { KEEP_THRESHOLD } from "../../../entities/roast/score";

/**
 * Green lots — every bean you have bought, and how its roasts have scored.
 *
 * The score bar spans 80–90 rather than 0–100. An SCA scale that starts at zero
 * renders every specialty coffee as a nearly-full bar, which is a chart that
 * cannot answer the only question the tab exists for: which lot is better.
 */

const COLUMNS =
  "grid-cols-[1fr_auto] lg:grid-cols-[1fr_140px_140px_80px_90px_90px_120px]";

const SORT_FIELD: Record<GreenLotSortParam, GreenLotSortField> = {
  name: "NAME",
  origin: "ORIGIN",
  process: "PROCESS",
  roasts: "ROAST_COUNT",
  scored: "SCORED_COUNT",
  spread: "SPREAD",
  avg: "AVERAGE_SCORE",
};

const HEADERS: { column: GreenLotSortParam; label: string; align: "left" | "right" }[] = [
  { column: "name", label: "Bean / lot", align: "left" },
  { column: "origin", label: "Origin", align: "left" },
  { column: "process", label: "Process", align: "left" },
  { column: "roasts", label: "Roasts", align: "right" },
  { column: "scored", label: "Scored", align: "right" },
  { column: "spread", label: "Spread", align: "right" },
  { column: "avg", label: "Avg", align: "right" },
];

function toSort(search: GreenLotSearch): GreenLotSort | undefined {
  if (!search.sort) return undefined;
  return {
    field: SORT_FIELD[search.sort],
    direction: search.dir === "desc" ? "DESC" : "ASC",
  };
}

export function GreenLotTable() {
  const search = useSearch({ from: "/green-lots" });
  const navigate = useNavigate({ from: "/green-lots" });

  const { data, loading, error } = useQuery(GreenLotListQuery, {
    variables: { sort: toSort(search) },
  });

  if (error) return <AppErrorBoundary error={error} />;

  const lots = data?.greenLots ?? [];

  const cycle = (column: GreenLotSortParam) => {
    const next = nextSortState({ sort: search.sort, dir: search.dir }, column);
    void navigate({ search: { sort: next.sort, dir: next.dir } });
  };

  return (
    <div>
      <PageHeader eyebrow="Green coffee · stock" title="Green lots">
        <Link
          to="/green-lots/new"
          search={true}
          className="cursor-pointer bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brass"
        >
          Add lot
        </Link>
      </PageHeader>

      <div
        className={`hidden ${COLUMNS} gap-4 rule-b-ink px-10 py-2.5 text-9 font-semibold tracking-caps-md uppercase text-muted lg:grid`}
      >
        {HEADERS.map((header) => (
          <button
            key={header.column}
            type="button"
            onClick={() => cycle(header.column)}
            aria-label={`Sort by ${header.label}`}
            className={`cursor-pointer bg-transparent p-0 font-[inherit] tracking-[inherit] uppercase ${
              header.align === "right" ? "text-right" : "text-left"
            } ${search.sort === header.column ? "text-ink" : "text-muted"}`}
          >
            {header.label}{" "}
            {sortIndicator({ sort: search.sort, dir: search.dir }, header.column)}
          </button>
        ))}
      </div>

      {loading && !data ? <RoutePending /> : null}
      {!loading && lots.length === 0 ? (
        <EmptyState>No green coffee on the books yet.</EmptyState>
      ) : null}

      {lots.map((lot) => {
        const average = lot.stats.averageScore;
        // 80–90 window, clamped. Anything outside it is off the scale the
        // tab is drawn for, not a reason to overflow the track.
        const barPct =
          average == null
            ? 0
            : Math.min(100, Math.max(0, ((average - 80) / 10) * 100));

        return (
          <Link
            key={lot.id}
            to="/green-lots/$lotId"
            params={{ lotId: lot.id }}
            // Keep the table's sort while the sheet is open, so closing it
            // returns to the same view (§4).
            search={true}
            className={`grid ${COLUMNS} items-center gap-4 rule-b-hair px-6 py-4 hover:bg-surface lg:px-10`}
          >
            <span className="flex flex-col gap-1">
              <span className="text-17 font-semibold tracking-slight">
                {lot.name}
              </span>
              <span className="font-mono text-11 text-muted">
                {lot.stats.scoredCount > 0
                  ? `Best batch ${lot.stats.bestBatch} at ${formatScore(lot.stats.bestScore ?? 0)} · last roasted ${lot.stats.lastRoastedAt ? formatDayMonth(lot.stats.lastRoastedAt) : EMPTY}`
                  : lot.stats.roastCount > 0
                    ? `${lot.stats.roastCount} roast${lot.stats.roastCount === 1 ? "" : "s"} logged, none scored yet`
                    : `${formatGrams(lot.remainingGrams)} on hand · not roasted yet`}
              </span>
            </span>

            <span className="hidden text-13 lg:block">{lot.origin ?? EMPTY}</span>
            <span className="hidden text-13 lg:block">
              {lot.process ?? EMPTY}
            </span>
            <span className="hidden text-right font-mono text-14 lg:block">
              {formatBatch(lot.stats.roastCount)}
            </span>
            <span className="hidden text-right font-mono text-14 text-muted lg:block">
              {lot.stats.scoredCount}
            </span>
            <span className="hidden text-right font-mono text-14 text-muted lg:block">
              {lot.stats.spread == null
                ? EMPTY
                : `±${lot.stats.spread.toFixed(2)}`}
            </span>

            <span className="flex flex-col items-end gap-1.5">
              <span className="font-mono text-17 font-semibold">
                {average == null ? EMPTY : formatScore(average)}
              </span>
              <span className="hidden h-1.5 w-full bg-track lg:block">
                <span
                  className={`block h-full ${
                    average != null && average >= KEEP_THRESHOLD
                      ? "bg-brass"
                      : "bg-bar"
                  }`}
                  style={{ width: `${barPct}%` }}
                />
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export { GREEN_LOT_SORT_FIELDS };
