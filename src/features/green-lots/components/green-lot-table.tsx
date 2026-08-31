import { Link, useSearch } from "@tanstack/react-router";
import { ArrowRight, Coffee, Plus } from "lucide-react";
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
 * Two-column development-object cards follow the supplied inventory screen.
 * Each keeps coffee identity, measurements, history and the next useful action
 * together without changing the underlying lot query or planner hand-off.
 *
 * Density and moisture are shown as MEASUREMENTS, not as bands. Null means
 * unmeasured and prints an em dash; this screen never infers a value from
 * origin or process, and never renders a bucket the planner might later stop
 * using.
 *
 */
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
        <QuickEntryButton className="hidden min-[761px]:flex" />
      </PageHeader>

      <p className="mb-10 max-w-[620px] text-18 leading-[1.45] tracking-snug">
        The coffee is the anchor. Measurements and history make each next plan
        more specific.
      </p>

      <Section
        eyebrow="Inventory"
        title="Active green lots"
        action={
          <Link
            to="/green-lots/new"
            search={true}
            className="flex cursor-pointer items-center gap-2 rule-ink bg-ink px-4 py-3 text-12 font-bold text-paper hover:bg-brown-dark"
          >
            <Plus size={15} aria-hidden />
            Add green lot
          </Link>
        }
      >
        <div className="grid max-w-[1080px] gap-3.5 sm:grid-cols-2">
          {loading && lots.length === 0 ? <RoutePending /> : null}
          {!loading && lots.length === 0 ? (
            <EmptyState>No green coffee on the books yet.</EmptyState>
          ) : null}

          {lots.map((lot) => (
            <article
              key={lot.id}
              className="flex min-h-[250px] shrink-0 flex-col justify-between rule-hair bg-white p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <span className="grid h-8 w-8 place-items-center rule-hair bg-paper text-brown">
                    <Coffee size={17} aria-hidden />
                  </span>
                  <Badge tone={lot.stats.roastCount > 0 ? "sage" : "blue"}>
                    {lot.stats.roastCount > 0 ? "Roast history" : "New lot"}
                  </Badge>
                </div>

                <Link
                  to="/green-lots/$lotId"
                  params={{ lotId: lot.id }}
                  search={true}
                  className="mt-5 block hover:text-brown-dark"
                >
                  <h3 className="text-20 font-bold tracking-heading">{lot.name}</h3>
                </Link>
                <p className="mt-1 text-11 text-muted">{identity(lot)}</p>
                {lot.producer ? (
                  <p className="mt-1 text-11 text-muted">{lot.producer}</p>
                ) : null}

                <dl className="mt-5 flex flex-wrap gap-x-4 gap-y-2 font-mono text-10 text-muted">
                  <div>
                    <dt className="inline">Density </dt>
                    <dd className="inline text-ink">
                      {lot.densityGramsPerLitre == null
                        ? EMPTY
                        : `${lot.densityGramsPerLitre} g/L`}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline">Moisture </dt>
                    <dd className="inline text-ink">
                      {lot.moisturePct == null ? EMPTY : `${lot.moisturePct}%`}
                    </dd>
                  </div>
                  {lot.arrivalDate ? (
                    <div>
                      <dt className="inline">Received </dt>
                      <dd className="inline text-ink">{lot.arrivalDate}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              <div className="mt-6">
                <p className="mb-3 text-11 text-muted">
                  {lot.stats.roastCount === 0
                    ? "No roast history on this lot yet"
                    : `${lot.stats.roastCount} ${lot.stats.roastCount === 1 ? "roast" : "roasts"}${
                        lot.stats.bestBatch ? ` · Best scored batch ${lot.stats.bestBatch}` : ""
                      }`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/roasts/plan"
                    search={{ lot: lot.id }}
                    className="flex min-h-9 items-center gap-1.5 bg-ink px-3 text-10 font-bold text-paper hover:bg-brown-dark"
                  >
                    Plan {lot.stats.roastCount === 0 ? "first" : "next"} roast
                    <ArrowRight size={13} aria-hidden />
                  </Link>
                  <Link
                    to="/green-lots/$lotId"
                    params={{ lotId: lot.id }}
                    search={true}
                    className="flex min-h-9 items-center rule-hair bg-white px-3 text-10 font-bold hover:border-ink"
                  >
                    Open lot
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </Section>
    </div>
  );
}

export { GREEN_LOT_SORT_FIELDS };
