import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronRight, Coffee, Plus } from "lucide-react";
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
import { Section } from "../../../shared/ui/section";
import { Badge } from "../../../shared/ui/badge";
import { QuickEntryButton } from "../../../shared/nav/quick-entry-button";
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
 * The coffee is the anchor of the whole product loop, so this reads as an
 * inventory rather than a spreadsheet: the bean's own name and its physical
 * measurements lead, and the scoring columns follow on a wide screen.
 *
 * Density and moisture are shown as MEASUREMENTS, not as bands. Null means
 * unmeasured and prints an em dash — this screen never infers a value from
 * origin or process, and never renders a bucket the planner might later stop
 * using.
 *
 * There is no score bar — the design carries one in the roast pane, where you
 * are comparing batches of the SAME bean and a bar means something. Across
 * different beans it would compare a natural Ethiopian against a washed
 * Guatemalan on one axis.
 *
 * Written out in full at both breakpoints rather than interpolated: Tailwind v4
 * scans source text, so a computed class name is never generated.
 */
const COLUMNS =
  "grid-cols-[34px_1fr_auto] lg:grid-cols-[34px_1fr_132px_104px_92px_64px_82px_74px_116px_16px]";

const SORT_FIELD: Record<GreenLotSortParam, GreenLotSortField> = {
  name: "NAME",
  origin: "ORIGIN",
  process: "PROCESS",
  roasts: "ROAST_COUNT",
  scored: "SCORED_COUNT",
  spread: "SPREAD",
  avg: "AVERAGE_SCORE",
};

/**
 * One entry per rendered column, in row order — a header that sorts a column
 * two places to its right is worse than no header at all. `column: null` is a
 * fact you cannot sort by: the server has no ordering for a pair of physical
 * readings, and inventing a client-side one would sort a page of a paged list.
 */
const HEADERS: {
  column: GreenLotSortParam | null;
  label: string;
  align: "left" | "right";
}[] = [
  { column: "name", label: "Bean / lot", align: "left" },
  { column: null, label: "Measured", align: "left" },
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

/** Physical measurements as recorded. Never derived, never bucketed here. */
function measurements(lot: GreenLot): string {
  const density =
    lot.densityGramsPerLitre == null ? EMPTY : `${lot.densityGramsPerLitre} g/L`;
  const moisture = lot.moisturePct == null ? EMPTY : `${lot.moisturePct}%`;
  return `${density} · ${moisture}`;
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
          className="flex cursor-pointer items-center gap-2 rule-ink bg-transparent px-4 py-3 text-12 font-bold hover:border-brown hover:text-brown-dark"
        >
          <Plus size={15} aria-hidden />
          Add green lot
        </Link>
        <QuickEntryButton />
      </PageHeader>

      <p className="mb-10 max-w-[620px] text-18 leading-[1.45] tracking-snug">
        The coffee is the anchor. Measurements and history make each next plan
        more specific.
      </p>

      {/* No section title: it would only repeat the page's own, and two
          headings reading "Green lots" tell a screen reader there are two
          things here. */}
      <Section
        eyebrow="Inventory"
        action={
          <span className="font-mono text-11 text-muted">
            {lots.length} {lots.length === 1 ? "lot" : "lots"}
          </span>
        }
      >
        <div
          // Same gap as the rows. Without it the header drifts left by one
          // gap per column and every label sits over the wrong values.
          className={`hidden ${COLUMNS} gap-3.5 rule-b-ink pb-2.5 font-mono text-10 tracking-mono uppercase text-muted lg:grid`}
        >
          <span />
          {HEADERS.map((header) =>
            header.column === null ? (
              <span
                key={header.label}
                className={header.align === "right" ? "text-right" : "text-left"}
              >
                {header.label}
              </span>
            ) : (
              <button
                key={header.label}
                type="button"
                onClick={() => cycle(header.column as GreenLotSortParam)}
                aria-label={`Sort by ${header.label}`}
                className={`cursor-pointer bg-transparent p-0 font-[inherit] tracking-[inherit] uppercase ${
                  header.align === "right" ? "text-right" : "text-left"
                } ${search.sort === header.column ? "text-ink" : "text-muted"}`}
              >
                {header.label}{" "}
                {sortIndicator(
                  { sort: search.sort, dir: search.dir },
                  header.column,
                )}
              </button>
            ),
          )}
          <span />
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
              className={`grid ${COLUMNS} items-center gap-3.5 rule-b-hair py-4 hover:bg-hover`}
            >
              <span className="grid h-8.5 w-8.5 place-items-center bg-surface text-brown">
                <Coffee size={17} aria-hidden />
              </span>

              <span className="flex flex-col gap-1">
                <b className="text-15 font-bold tracking-slight">{lot.name}</b>
                <small className="text-11 text-muted">{subLine(lot)}</small>
              </span>

              <span className="hidden font-mono text-11 text-muted lg:block">
                {measurements(lot)}
              </span>
              <span className="hidden text-13 lg:block">
                {lot.origin ?? EMPTY}
              </span>
              {/* Caps in the accent, not body text: the process is a category,
                  and the accent makes the column scannable without a rule
                  between it and the origin beside it. */}
              <span className="hidden text-10 font-bold tracking-label-md uppercase text-brown lg:block">
                {lot.process ?? EMPTY}
              </span>
              <span className="hidden text-right font-mono text-13 lg:block">
                {formatBatch(lot.stats.roastCount)}
              </span>
              <span className="hidden text-right font-mono text-12 text-muted lg:block">
                {lot.stats.scoredCount} scored
              </span>
              <span className="hidden text-right font-mono text-12 text-muted lg:block">
                {lot.stats.spread == null
                  ? EMPTY
                  : `±${lot.stats.spread.toFixed(2)}`}
              </span>

              <span className="flex items-center justify-end gap-3">
                <span className="font-mono text-18 font-bold">
                  {average == null ? EMPTY : formatScore(average)}
                </span>
                <Badge tone={lot.stats.roastCount > 0 ? "sage" : "neutral"}>
                  {lot.stats.roastCount}{" "}
                  {lot.stats.roastCount === 1 ? "roast" : "roasts"}
                </Badge>
              </span>

              <ChevronRight
                size={16}
                aria-hidden
                className="hidden text-muted lg:block"
              />
            </Link>
          );
        })}
      </Section>
    </div>
  );
}

export { GREEN_LOT_SORT_FIELDS };
