import type { ReactNode } from "react";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery } from "@apollo/client/react";
import {
  RoastFacetsQuery,
  RoastListQuery,
} from "../../graphql/roasts.graphql";
import { toRoastFilter, toRoastSort } from "../../lib/roast-filter";
import { nextSortState, sortIndicator } from "../../lib/sort-cycle";
import {
  ROAST_SORT_FIELDS,
  type RoastSortField,
} from "../../schemas/roast-search";
import { formatDtr } from "../../lib/roast-metrics";
import { PageHeader } from "../../../../shared/ui/page-header";
import { RoutePending } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import {
  FilterPopover,
  FilterTokens,
  type FilterField,
  type FilterValues,
} from "../../../../shared/filters/components/filter-popover/filter-popover";
import { EMPTY, formatDayMonth, formatScore } from "../../../../shared/lib/format";
import { formatClock, formatGramsCompact } from "../../../../entities/measurement";
import {
  ROAST_STATUS_META,
  toStatusSlug,
  type RoastStatusValue,
} from "../../../../entities/roast/status";
import { scoreColorClass } from "../../../../entities/roast/score";
import { useQuickEntryIntent } from "../../../../shared/nav/quick-entry-intent";
import { QuickEntry } from "../quick-entry/quick-entry";
import { usePaneWidth } from "./use-pane-width";

/**
 * The roast log.
 *
 * All filter and sort state lives in the URL (§4). This component reads it,
 * writes it, and owns none of it — which is what makes a filtered view
 * shareable, refresh-proof and back-button-correct.
 *
 * Ported from the design's log page, with one structural change the scaffold
 * mandates (§5): the canvas kept a 460px selected-roast pane pinned beside the
 * table. Details are a child route rendered over the table instead, so the
 * table runs full width and a roast has its own URL.
 */

/**
 * Written out in full at both breakpoints rather than interpolated.
 *
 * Tailwind v4 scans source TEXT for candidate class names, so a template
 * literal like `lg:${COLUMNS}` produces a class the compiler never sees and
 * never generates — the row silently keeps its mobile grid on desktop and the
 * columns stop lining up with their own header.
 */
const ROW_GRID =
  "grid grid-cols-[52px_1fr_76px] lg:grid-cols-[52px_74px_1fr_66px_70px_70px_68px_76px]";
const HEADER_GRID =
  "grid-cols-[52px_74px_1fr_66px_70px_70px_68px_76px]";

/**
 * Only two columns sort, and that is the design's decision, not an omission:
 * DTR and Cup are plain `<span>`s in the canvas. Roast dates and bean names are
 * how you find a roast; DTR and score are how you judge one, and the pane
 * already ranks a lot's batches by score without touching the table's order.
 *
 * The URL schema still accepts `sort=dtr`, so a link that predates this keeps
 * working — there is simply no header that writes it.
 */
const SORTABLE: Partial<Record<string, RoastSortField>> = {
  roasted: "roastDate",
  bean: "bean",
};

/**
 * `pane` is the selected-roast column, handed in by the route so routing stays
 * in the route file. It has to render INSIDE this component: the design splits
 * into two columns only at the table header row — the masthead, status chips
 * and filter bar all run full width above it.
 */
export function RoastTable({ pane }: { pane?: ReactNode }) {
  const search = useSearch({ from: "/roasts" });
  const navigate = useNavigate({ from: "/roasts" });
  // Which row the pane is showing. `strict: false` because /roasts itself has
  // no roastId — the pane falls back to the first row there.
  const { roastId } = useParams({ strict: false });
  const pane_ = usePaneWidth();
  // Quick entry is state, not a route: the design opens it over whatever you
  // were doing and discards the draft on cancel. There is nothing in a
  // half-typed bean name worth putting in a URL. The state is shared rather
  // than local only because Today's identical button lives in another feature
  // — see quick-entry-intent.
  const quickEntry = useQuickEntryIntent();

  const { data, loading, error, fetchMore } = useQuery(RoastListQuery, {
    variables: {
      filter: toRoastFilter(search),
      sort: toRoastSort(search),
      first: 25,
    },
  });
  const facets = useQuery(RoastFacetsQuery);

  const patch = (next: FilterValues) => {
    void navigate({
      search: (current) => ({ ...current, ...next }),
      replace: true,
    });
  };

  const cycleSort = (column: RoastSortField) => {
    const next = nextSortState(
      { sort: search.sort, dir: search.dir },
      column,
    );
    void navigate({
      search: (current) => ({ ...current, sort: next.sort, dir: next.dir }),
    });
  };

  if (error) return <AppErrorBoundary error={error} />;

  const connection = data?.roasts;
  const rows = connection?.edges ?? [];
  // Mirrors the design: with no roast in the URL the pane shows the first row,
  // so the first row is what reads as selected.
  const selectedId = roastId ?? rows[0]?.node.id;
  const fields = toFilterFields(facets.data);

  const statusFacets = facets.data?.roastFilterFacets.statuses ?? [];

  return (
    <div>
      <PageHeader eyebrow="Production log · 2026" title="Roast log">
        {/* Mobile gets the count here and the action at the foot of the list,
            where the thumb already is; desktop gets the action here. */}
        <span className="font-mono text-11 text-muted lg:hidden">
          {connection?.unfilteredCount ?? 0} total
        </span>
        <button
          type="button"
          onClick={quickEntry.request}
          className="hidden cursor-pointer bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brass lg:block"
        >
          Log roast
        </button>
      </PageHeader>

      {quickEntry.requested ? (
        <QuickEntry
          onDismiss={quickEntry.clear}
          // The design clears the status filter and the search box on save, so
          // the draft you just logged is visible instead of hidden behind
          // whatever you were looking at. Landing on /roasts also puts it in
          // the pane, since the pane falls back to the first row.
          onLogged={() =>
            void navigate({
              to: "/roasts",
              search: (current) => ({
                ...current,
                status: undefined,
                q: undefined,
              }),
            })
          }
        />
      ) : null}

      {/* Status chips double as filter shortcuts — they write to the URL like
          everything else, so a chip and a popover selection are the same act. */}
      <div className="grid grid-cols-2 rule-b-ink md:grid-cols-4">
        {(["DRAFT", "RESTING", "READY", "CUPPED"] as RoastStatusValue[]).map(
          (status) => {
            const meta = ROAST_STATUS_META[status];
            const slug = toStatusSlug(status);
            const on = (search.status ?? "").split(",").includes(slug);
            const count =
              statusFacets.find((facet) => facet.value === status)?.count ?? 0;

            return (
              <button
                key={status}
                type="button"
                onClick={() =>
                  patch({ status: on ? undefined : slug })
                }
                className={`flex cursor-pointer flex-col gap-2 rule-r-soft px-5 pt-5 pb-5.5 text-left hover:bg-signal hover:text-ink ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                <span className="text-10 font-semibold tracking-caps-md uppercase">
                  {meta.label}
                </span>
                <span className="text-30 leading-none font-bold tracking-title sm:text-38">
                  {count}
                </span>
                <span className="text-11 font-medium tracking-[0.04em] opacity-70">
                  {meta.hint}
                </span>
              </button>
            );
          },
        )}
      </div>

      <div className="flex items-center gap-4 px-6 pt-4 sm:px-10">
        <input
          value={search.q ?? ""}
          onChange={(event) => patch({ q: event.target.value || undefined })}
          placeholder="Search bean, origin, batch, roaster…"
          aria-label="Search roasts"
          className="flex-1 rule-b-ink bg-transparent py-2 text-15 outline-none"
        />
        {hasAnyFilter(search) ? (
          <button
            type="button"
            onClick={() =>
              void navigate({ search: {}, replace: true })
            }
            className="cursor-pointer rule-soft px-3 py-1.5 text-9 font-semibold tracking-label-lg whitespace-nowrap uppercase text-muted hover:border-ink hover:text-ink"
          >
            Clear all
          </button>
        ) : null}
      </div>

      <div className="relative flex flex-wrap items-center gap-2 rule-b-ink px-6 pt-3 pb-3.5 sm:px-10">
        <FilterTokens fields={fields} values={search} onChange={patch} />
        <FilterPopover fields={fields} values={search} onApply={patch} />
        <span className="ml-auto font-mono text-11 text-muted">
          {connection
            ? `${connection.totalCount} / ${connection.unfilteredCount} roasts shown`
            : "…"}
        </span>
      </div>

      {/* No `items-start`: the columns stretch, so the ink rule runs the full
          height of the row rather than stopping at the last table row. The
          pane width is a CSS variable so the divider can drag it. */}
      <div
        ref={pane_.containerRef}
        style={{ "--pane-w": `${pane_.width}px` } as React.CSSProperties}
        className="lg:grid lg:grid-cols-[1fr_var(--pane-w)] lg:min-h-[660px]"
      >
      <div className="lg:rule-r-ink">
      <div
        className={`hidden ${HEADER_GRID} rule-b-ink py-2.5 pr-6 pl-10 text-9 font-semibold tracking-caps-md uppercase text-muted lg:grid`}
      >
        <span>Batch</span>
        <SortHeader label="Roasted" column={SORTABLE["roasted"]!} search={search} onClick={cycleSort} />
        <SortHeader label="Bean / lot" column={SORTABLE["bean"]!} search={search} onClick={cycleSort} />
        <span className="text-right">Size</span>
        <span className="text-right">FC</span>
        <span className="text-right">Drop</span>
        <span className="text-right">DTR</span>
        <span className="text-right">Cup</span>
      </div>

      {loading && !data ? <RoutePending /> : null}

      {!loading && rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3.5 px-6 py-16 sm:px-10">
          <span className="text-22 font-bold tracking-snug">
            {search.q
              ? `No roasts match “${search.q}”`
              : "No roasts match these filters"}
          </span>
          <span className="text-13 text-muted">
            Nothing logged for this lot yet.
          </span>
          <div className="flex gap-2.5 pt-1.5">
            <button
              type="button"
              onClick={quickEntry.request}
              className="cursor-pointer bg-ink px-5 py-3.5 text-10 font-semibold tracking-label-lg uppercase text-paper"
            >
              Log roast
            </button>
            <button
              type="button"
              onClick={() => void navigate({ search: {}, replace: true })}
              className="cursor-pointer rule-ink px-5 py-3.5 text-10 font-semibold tracking-label-lg uppercase"
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : null}

      {rows.map(({ node }) => {
        const meta = ROAST_STATUS_META[node.status as RoastStatusValue];
        const score = node.cupping?.total ?? null;

        return (
          <Link
            key={node.id}
            to="/roasts/$roastId"
            params={{ roastId: node.id }}
            // Carry the current filters into the modal route. Without this the
            // router drops them, and closing the modal lands on an unfiltered
            // log — which is the failure §4 exists to prevent.
            search={true}
            // Selecting a row is not a page change — keep the scroll position
            // so the table stays where you were reading it.
            resetScroll={false}
            className={`${ROW_GRID} items-center rule-b-hair py-3 pr-6 pl-6 hover:bg-surface lg:pl-10 ${
              node.id === selectedId ? "bg-surface" : "bg-transparent"
            }`}
          >
            <span className="font-mono text-12 text-muted">{node.batch}</span>
            <span className="hidden font-mono text-12 lg:block">
              {formatDayMonth(node.roastDate)}
            </span>
            <span className="flex flex-col gap-0.5 pr-4">
              <span className="text-15 font-semibold tracking-slight">
                {node.greenLot.name}
              </span>
              <span
                className={`text-10 font-semibold tracking-label-md uppercase ${meta.colorClass}`}
              >
                {meta.label} · {node.greenLot.process ?? EMPTY} ·{" "}
                {node.roaster?.name ?? EMPTY}
              </span>
            </span>
            <span className="hidden text-right font-mono text-12 text-muted lg:block">
              {node.greenInGrams ? formatGramsCompact(node.greenInGrams) : EMPTY}
            </span>
            <span className="hidden text-right font-mono text-12 lg:block">
              {node.firstCrackSeconds != null
                ? formatClock(node.firstCrackSeconds)
                : EMPTY}
            </span>
            <span className="hidden text-right font-mono text-12 lg:block">
              {node.dropSeconds != null ? formatClock(node.dropSeconds) : EMPTY}
            </span>
            <span className="hidden text-right font-mono text-12 lg:block">
              {formatDtr(node.dtrPct)}
            </span>
            <span
              className={`text-right font-mono text-17 font-semibold ${scoreColorClass(score)}`}
            >
              {score == null ? EMPTY : formatScore(score)}
            </span>
          </Link>
        );
      })}

      {connection?.pageInfo.hasNextPage ? (
        <div className="flex justify-center px-6 py-8 sm:px-10">
          <button
            type="button"
            onClick={() =>
              void fetchMore({
                variables: { after: connection.pageInfo.endCursor },
              })
            }
            className="cursor-pointer rule-ink px-6 py-3.5 text-10 font-semibold tracking-label-lg uppercase hover:bg-signal"
          >
            Load more
          </button>
        </div>
      ) : null}

      <button
        type="button"
        onClick={quickEntry.request}
        className="w-full cursor-pointer bg-ink px-5 py-4.5 text-12 font-semibold tracking-label-lg uppercase text-paper lg:hidden"
      >
        + Log roast
      </button>
      </div>

      {/* `self-start` opts the pane out of stretching so it can stick; the
          height cap gives it its own scrollbar when the roast is taller than
          the viewport, and none at all when it fits. */}
      <div className="relative lg:sticky lg:top-0 lg:max-h-screen lg:self-start lg:overflow-y-auto">
        {/* Sits over the ink rule. 9px of grab area for a 1px line, because a
            1px target is not a target. */}
        <div
          {...pane_.handleProps}
          onDoubleClick={pane_.reset}
          title="Drag to resize · double-click to reset"
          className="absolute inset-y-0 -left-1 z-10 hidden w-2.5 cursor-col-resize hover:bg-brass/30 focus-visible:bg-brass/40 lg:block"
        />
        {pane}
      </div>
      </div>
    </div>
  );
}

function SortHeader({
  label,
  column,
  search,
  onClick,
  align = "left",
}: {
  label: string;
  column: RoastSortField;
  search: { sort?: RoastSortField | undefined; dir?: "asc" | "desc" | undefined };
  onClick: (column: RoastSortField) => void;
  align?: "left" | "right";
}) {
  const arrow = sortIndicator(search, column);
  return (
    <button
      type="button"
      onClick={() => onClick(column)}
      aria-label={`Sort by ${label}`}
      className={`cursor-pointer bg-transparent p-0 font-[inherit] tracking-[inherit] uppercase ${
        align === "right" ? "text-right" : "text-left"
      } ${arrow ? "text-ink" : "text-muted"}`}
    >
      {label} {arrow}
    </button>
  );
}

type Facets = { roastFilterFacets: Record<string, { value: string; label: string; count: number }[]> };

/**
 * The design's `FIELDS`, in its order and with nothing added.
 *
 * There is deliberately no "Bean / lot" field: the design filters to a lot
 * through the search box, which is what the green-lot sheet's "See its roasts"
 * writes. A sixth field here would be an invention, and the `bean` search param
 * would have two owners.
 */
function toFilterFields(data: Facets | undefined): FilterField[] {
  const facets = data?.roastFilterFacets;
  return [
    { key: "process", label: "Process", kind: "list", options: facets?.["processes"] ?? [] },
    { key: "size", label: "Batch size", kind: "list", options: facets?.["batchSizes"] ?? [] },
    { key: "roaster", label: "Roaster", kind: "list", options: facets?.["roasters"] ?? [] },
    { key: "origin", label: "Origin", kind: "list", options: facets?.["origins"] ?? [] },
    {
      key: "status",
      label: "Status",
      kind: "list",
      // Slug for the URL, label from the entity table rather than the server's
      // — the design reads these off its own STATUS map, and the four words
      // are a display decision the schema has no opinion about.
      options: (facets?.["statuses"] ?? []).map((option) => ({
        ...option,
        value: option.value.toLowerCase(),
        label:
          ROAST_STATUS_META[option.value as RoastStatusValue]?.label ??
          option.label,
      })),
    },
    { key: "date", label: "Roasted", kind: "dateRange", fromKey: "from", toKey: "to" },
  ];
}

const hasAnyFilter = (search: Record<string, unknown>): boolean =>
  ["q", "bean", "process", "roaster", "origin", "size", "status", "from", "to"].some(
    (key) => search[key] !== undefined,
  );
// `bean` stays in that list although the popover no longer offers it: a URL
// carrying ?bean= is still a filtered log, and Clear all has to clear it.

export { ROAST_SORT_FIELDS };
