import { Link, useSearch } from "@tanstack/react-router";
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
import { PageHeader } from "../../../shared/ui/page-header";
import { Section } from "../../../shared/ui/section";
import { Badge } from "../../../shared/ui/badge";
import { QuickEntryButton } from "../../../shared/nav/quick-entry-button";
import { RoutePending, EmptyState } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { EMPTY } from "../../../shared/lib/format";

/**
 * Green lots — the inventory, laid out as the redesign draws it.
 *
 * FIVE TRACKS, AND THE REDESIGN'S OWN: an icon, the bean and its identity, the
 * two physical readings, the roast count, a chevron. That is the whole row. The
 * wide sortable grid it replaces put origin, process, roasts, scored and spread
 * in five separate columns, which on a full-width page spread one lot across an
 * arm's length of screen.
 *
 * Its geometry is the redesign's `.machine-row`, the sibling this row has no
 * stylesheet of its own for: 40px / 1fr / auto / auto / 18px, and below `lg` the
 * two middle tracks drop out exactly as that row's do.
 *
 * Density and moisture are shown as MEASUREMENTS, not as bands. Null means
 * unmeasured and prints an em dash; this screen never infers a value from
 * origin or process, and never renders a bucket the planner might later stop
 * using.
 *
 * Written out in full at both breakpoints rather than interpolated: Tailwind v4
 * scans source text, so a computed class name is never generated.
 */
const ROW =
  "grid grid-cols-[34px_1fr_18px] items-center gap-3.5 lg:grid-cols-[40px_1fr_auto_auto_18px]";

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
 * The URL still orders the list, though nothing on this page writes it any
 * more: the redesign's row carries no sortable headers, and a link someone
 * saved as `?sort=avg&dir=desc` should not quietly stop working.
 */
function toSort(search: GreenLotSearch): GreenLotSort | undefined {
  if (!search.sort) return undefined;
  return {
    field: SORT_FIELD[search.sort],
    direction: search.dir === "desc" ? "DESC" : "ASC",
  };
}

/** The lot's own identity, in the redesign's order. Facts, never inferences. */
const identity = (lot: GreenLot): string =>
  [lot.origin, lot.process, lot.variety].filter(Boolean).join(" · ") || EMPTY;

export function GreenLotTable() {
  const search = useSearch({ from: "/green-lots" });

  // ONE authority. These are the same rows, from the same table, that
  // POST /api/plans/resolve reads a lot's density and moisture out of.
  const { lots, loading, error } = useGreenLots(toSort(search));

  if (error) return <AppErrorBoundary error={error} />;

  return (
    <div>
      <PageHeader eyebrow="Origin · process" title="Green lots">
        <QuickEntryButton />
      </PageHeader>

      <p className="mb-10 max-w-[620px] text-18 leading-[1.45] tracking-snug">
        The coffee is the anchor. Measurements and history make each next plan
        more specific.
      </p>

      <Section eyebrow="Inventory" title="Green lots">
        {/* Capped, not full-bleed. A bean's name and its readings sitting an
            arm's length apart is not a row — it is two columns pretending to be
            one. The section's own rule still spans the page. */}
        <div className="grid max-w-[1100px]">
          {loading && lots.length === 0 ? <RoutePending /> : null}
          {!loading && lots.length === 0 ? (
            <EmptyState>No green coffee on the books yet.</EmptyState>
          ) : null}

          {lots.map((lot) => (
            <Link
              key={lot.id}
              to="/green-lots/$lotId"
              params={{ lotId: lot.id }}
              // Keep the list's order while the sheet is open, so closing it
              // returns to the same view (§4).
              search={true}
              className={`${ROW} rule-b-hair py-4 text-left hover:bg-hover`}
            >
              <span className="grid h-8.5 w-8.5 place-items-center bg-surface text-brown">
                <Coffee size={18} aria-hidden />
              </span>

              <span className="min-w-0">
                <b className="block text-14 font-bold">{lot.name}</b>
                <small className="mt-1 block text-11 text-muted">
                  {identity(lot)}
                </small>
              </span>

              {/* Two readings, one above the other, as the redesign sets them. */}
              <span className="hidden font-mono text-10 leading-[1.7] text-muted lg:block">
                {lot.densityGramsPerLitre == null
                  ? EMPTY
                  : `${lot.densityGramsPerLitre} g/L`}
                <br />
                {lot.moisturePct == null ? EMPTY : `${lot.moisturePct}%`}
              </span>

              <span className="hidden lg:block">
                <Badge tone="sage">
                  {lot.stats.roastCount}{" "}
                  {lot.stats.roastCount === 1 ? "roast" : "roasts"}
                </Badge>
              </span>

              <ChevronRight size={16} aria-hidden className="text-muted" />
            </Link>
          ))}
        </div>
      </Section>

      {/* Below the list, where the redesign puts it: adding a coffee is what
          you do after reading the ones you have, not instead of. */}
      <Link
        to="/green-lots/new"
        search={true}
        className="flex w-max cursor-pointer items-center gap-2 rule-ink bg-ink px-4 py-3 text-12 font-bold text-paper hover:bg-brown-dark"
      >
        <Plus size={15} aria-hidden />
        Add green lot
      </Link>
    </div>
  );
}

export { GREEN_LOT_SORT_FIELDS };
