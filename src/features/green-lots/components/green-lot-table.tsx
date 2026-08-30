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
  formatDayMonth,
  formatScore,
} from "../../../shared/lib/format";

/**
 * Green lots — every bean you have bought, and how its roasts have scored.
 *
 * AN INVENTORY, NOT A SPREADSHEET. The redesign reads this as a list of
 * coffees: the bean's name leads, its identity sits under it, and the numbers
 * follow on the right. The wide sortable grid it replaces put origin, process,
 * roasts, scored and spread in five separate tracks, which on a full-width page
 * spread one lot across an arm's length of screen.
 *
 * Sorting did not go with it. It moved to the bar above the list, which is the
 * redesign's own idiom for exactly this and keeps the three-state cycle and the
 * URL contract untouched — the header row was the affordance, never the
 * behaviour.
 *
 * Density and moisture are shown as MEASUREMENTS, not as bands. Null means
 * unmeasured and prints an em dash; this screen never infers a value from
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
const ROW =
  "grid grid-cols-[34px_1fr_auto] gap-3.5 lg:grid-cols-[34px_1fr_128px_80px_104px_16px] lg:gap-5";

const SORT_FIELD: Record<GreenLotSortParam, GreenLotSortField> = {
  name: "NAME",
  origin: "ORIGIN",
  process: "PROCESS",
  roasts: "ROAST_COUNT",
  scored: "SCORED_COUNT",
  spread: "SPREAD",
  avg: "AVERAGE_SCORE",
};

/** Every ordering the server can actually produce, in the order they read. */
const SORTS: { column: GreenLotSortParam; label: string }[] = [
  { column: "name", label: "Bean" },
  { column: "origin", label: "Origin" },
  { column: "process", label: "Process" },
  { column: "roasts", label: "Roasts" },
  { column: "scored", label: "Scored" },
  { column: "spread", label: "Spread" },
  { column: "avg", label: "Avg" },
];

function toSort(search: GreenLotSearch): GreenLotSort | undefined {
  if (!search.sort) return undefined;
  return {
    field: SORT_FIELD[search.sort],
    direction: search.dir === "desc" ? "DESC" : "ASC",
  };
}

/** The lot's own identity, in the redesign's order. Facts, never inferences. */
function identity(lot: GreenLot): string {
  return (
    [lot.origin, lot.process, lot.variety].filter(Boolean).join(" · ") || EMPTY
  );
}

/**
 * The second line under the bean name. Three states, and which one you get says
 * what the lot is for: a scored lot advertises its best batch, an unscored one
 * says how much you have roasted without judging it, and a fresh one says when
 * it arrived. Stock is deliberately not in here — weights come later.
 */
function history(lot: GreenLot): string {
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
    : "Not roasted yet";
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
        {/* Capped, not full-bleed. A bean's name and its readings sitting an
            arm's length apart is not a row — it is two columns pretending to be
            one. The section's own rule still spans the page. */}
        <div className="max-w-[1100px]">
        <div className="mb-5 flex flex-wrap items-center gap-2 rule-b-hair pb-4">
          <span className="mr-2 font-mono text-10 tracking-mono uppercase text-muted">
            Sort
          </span>
          {SORTS.map(({ column, label }) => {
            const on = search.sort === column;
            return (
              <button
                key={column}
                type="button"
                onClick={() => cycle(column)}
                aria-label={`Sort by ${label}`}
                aria-pressed={on}
                className={`cursor-pointer rule-hair px-2.5 py-1.5 font-mono text-10 tracking-mono uppercase ${
                  on ? "border-ink text-ink" : "text-muted hover:border-ink"
                }`}
              >
                {label}{" "}
                {sortIndicator({ sort: search.sort, dir: search.dir }, column)}
              </button>
            );
          })}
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
              className={`${ROW} items-center rule-b-hair py-4 hover:bg-hover`}
            >
              <span className="grid h-8.5 w-8.5 place-items-center bg-surface text-brown">
                <Coffee size={17} aria-hidden />
              </span>

              <span className="flex min-w-0 flex-col gap-1">
                <b className="text-15 font-bold tracking-slight">{lot.name}</b>
                <small className="text-11 text-muted">{identity(lot)}</small>
                <small className="text-11 text-dim">{history(lot)}</small>
              </span>

              {/* Two readings, stacked and right-aligned so the units line up
                  down the column rather than ragging against the names. */}
              <span className="hidden text-right font-mono text-11 leading-[1.6] text-muted lg:block">
                {lot.densityGramsPerLitre == null
                  ? EMPTY
                  : `${lot.densityGramsPerLitre} g/L`}
                <br />
                {lot.moisturePct == null ? EMPTY : `${lot.moisturePct}%`}
              </span>

              <span className="hidden text-right font-mono text-18 font-bold lg:block">
                {average == null ? EMPTY : formatScore(average)}
              </span>

              {/* Fixed track, so the badges form a straight edge instead of
                  ragging with the length of the word. */}
              <span className="flex lg:justify-start">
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
        </div>
      </Section>
    </div>
  );
}

export { GREEN_LOT_SORT_FIELDS };
