import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useGreenLots } from "../hooks/use-green-lots";
import type {
  GreenLot,
  GreenLotSort,
  GreenLotSortField,
} from "../../../shared/api/contracts";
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

/**
 * Green lots — every bean you have bought, and how its roasts have scored.
 *
 * The row is a summary, not a chart: seven columns of numbers and one line of
 * prose under the name saying what the lot's best batch was. There is no score
 * bar — the design carries one in the roast pane, where you are comparing
 * batches of the SAME bean and a bar means something. Across different beans it
 * would compare a natural Ethiopian against a washed Guatemalan on one axis.
 *
 * Written out in full at both breakpoints rather than interpolated: Tailwind v4
 * scans source text, so a computed class name is never generated.
 */
const COLUMNS =
  "grid-cols-[1fr_auto] lg:grid-cols-[1fr_180px_150px_96px_96px_110px_96px]";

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

/**
 * The line under the bean name. Three states, and which one you get says what
 * the lot is for: a scored lot advertises its best batch, an unscored one says
 * how much you have roasted without judging it, and a fresh one says when it
 * arrived. Stock is deliberately not in here — weights come later.
 */
function subLine(lot: GreenLot): string {
  const { stats } = lot;
  const last = stats.lastRoastedAt ? formatDayMonth(stats.lastRoastedAt) : EMPTY;

  if (stats.scoredCount > 0) {
    return `Best batch ${stats.bestBatch} at ${formatScore(stats.bestScore ?? 0)} · last roasted ${last}`;
  }
  if (stats.roastCount > 0) {
    return `${stats.roastCount} ${stats.roastCount === 1 ? "roast" : "roasts"} logged, none scored yet · last roasted ${last}`;
  }
  return lot.arrivalDate
    ? `Arrived ${formatDayMonth(lot.arrivalDate)} · not roasted yet`
    : "not roasted yet";
}

export function GreenLotTable() {
  const search = useSearch({ from: "/green-lots" });
  const navigate = useNavigate({ from: "/green-lots" });

  // ONE authority. These are the same rows, from the same table, that
  // POST /api/plans/resolve reads a lot's density and moisture out of.
  const { lots, loading, error } = useGreenLots(toSort(search));

  if (error) return <AppErrorBoundary error={error} />;

  const cycle = (column: GreenLotSortParam) => {
    const next = nextSortState({ sort: search.sort, dir: search.dir }, column);
    void navigate({ search: { sort: next.sort, dir: next.dir } });
  };

  return (
    <div>
      <PageHeader eyebrow="Origin · process" title="Green lots">
        <Link
          to="/green-lots/new"
          search={true}
          className="flex cursor-pointer items-center gap-3 bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brass"
        >
          {/* Two boxes, because the glyph has two different centres to satisfy.
              The OUTER span has a ZERO line box, so the 19px `+` adds width to
              the button without adding height: the label's own line box is the
              only thing setting it, exactly as on the Log roast button, and the
              two primary actions come out the same height on every page. The
              glyph overflows that empty box symmetrically and `items-center`
              centres it against the caps. The INNER span is translated, because
              a `+` is drawn about 0.1em below the middle of its own line box and
              would otherwise read low. A transform does not affect layout, so
              nudging the glyph cannot pull the box off centre again — which is
              exactly what the design's `margin: -2px` did. */}
          <span className="block text-19 leading-[0] font-normal tracking-normal">
            <span className="block -translate-y-[0.1em]">+</span>
          </span>
          <span className="-mr-[0.12em] block">Add green lot</span>
        </Link>
      </PageHeader>

      <div
        className={`hidden ${COLUMNS} rule-b-ink px-10 py-2.5 text-9 font-semibold tracking-caps-md uppercase text-muted lg:grid`}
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

      {loading && lots.length === 0 ? <RoutePending /> : null}
      {!loading && lots.length === 0 ? (
        <EmptyState>No green coffee on the books yet.</EmptyState>
      ) : null}

      {lots.map((lot) => {
        const average = lot.stats.averageScore;

        return (
          <Link
            key={lot.id}
            to="/green-lots/$lotId"
            params={{ lotId: lot.id }}
            // Keep the table's sort while the sheet is open, so closing it
            // returns to the same view (§4).
            search={true}
            className={`grid ${COLUMNS} items-center rule-b-hair px-6 py-4 hover:bg-surface lg:px-10 lg:py-4.5`}
          >
            <span className="flex flex-col gap-1">
              <span className="text-18 font-semibold tracking-tight">
                {lot.name}
              </span>
              <span className="text-11 text-muted">{subLine(lot)}</span>
            </span>

            <span className="hidden text-13 lg:block">{lot.origin ?? EMPTY}</span>
            {/* Brass caps, not body text: the process is a category, and the
                design uses the accent to make the column scannable without a
                rule between it and the origin beside it. */}
            <span className="hidden text-10 font-semibold tracking-label-md uppercase text-brass lg:block">
              {lot.process ?? EMPTY}
            </span>
            <span className="hidden text-right font-mono text-14 lg:block">
              {formatBatch(lot.stats.roastCount)}
            </span>
            <span className="hidden text-right font-mono text-12 text-muted lg:block">
              {lot.stats.scoredCount} scored
            </span>
            <span className="hidden text-right font-mono text-13 text-muted lg:block">
              {lot.stats.spread == null
                ? EMPTY
                : `±${lot.stats.spread.toFixed(2)}`}
            </span>

            <span className="text-right font-mono text-20 font-semibold">
              {average == null ? EMPTY : formatScore(average)}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export { GREEN_LOT_SORT_FIELDS };
