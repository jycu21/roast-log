import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useRoastList } from "../../hooks/use-roast-api";
import { toRoastFilter, toRoastSort } from "../../lib/roast-filter";
import { nextSortState, sortIndicator } from "../../lib/sort-cycle";
import {
  ROAST_SORT_FIELDS,
  type RoastSortField,
} from "../../schemas/roast-search";
import { formatDtr } from "../../lib/roast-metrics";
import { PageHeader } from "../../../../shared/ui/page-header";
import { Section } from "../../../../shared/ui/section";
import { Badge, type BadgeTone } from "../../../../shared/ui/badge";
import { QuickEntryButton } from "../../../../shared/nav/quick-entry-button";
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
  type RoastStatusValue,
} from "../../../../entities/roast/status";
import { scoreColorClass } from "../../../../entities/roast/score";
import { useQuickEntryIntent } from "../../../../shared/nav/quick-entry-intent";
import { QuickEntry } from "../quick-entry/quick-entry";
import { SourceBadge } from "../roast-details/source-badge";
import { RoastSummaryPanel } from "../roast-details/roast-summary-panel";
import { MotionSwap } from "../../../../shared/ui/motion-swap";

/**
 * The roast log — the dependable historical memory of the operation.
 *
 * All filter and sort state lives in the URL (§4). This component reads it,
 * writes it, and owns none of it — which is what makes a filtered view
 * shareable, refresh-proof and back-button-correct, and what makes opening a
 * roast and coming back land on the same view you left.
 *
 * On wide screens a selected roast sits beside the ledger. At intermediate
 * widths those surfaces stack, and on phones the selected roast becomes the
 * existing full-width detail route. The table remains the same server-backed,
 * pageable ledger in every layout.
 */

/**
 * Written out in full rather than interpolated: Tailwind v4 scans source TEXT,
 * so a template literal like `lg:${COLUMNS}` produces a class the compiler
 * never sees and never generates.
 *
 * `min-w-[1080px]` inside an `overflow-x-auto` parent is what makes the ledger
 * dense on desktop and swipeable on a phone, instead of collapsing eleven
 * columns into three and hiding the numbers you came here for.
 */
const LEDGER_GRID =
  "grid min-w-[1080px] grid-cols-[70px_88px_1.25fr_0.75fr_1.25fr_58px_58px_58px_70px_104px_18px] items-center gap-3";

/**
 * Which headers sort. The list matches what the server can order by — a header
 * that quietly sorted one page of a paged list would be a lie.
 */
const SORTABLE: Partial<Record<string, RoastSortField>> = {
  roasted: "roastDate",
  bean: "bean",
  dtr: "dtr",
  cup: "score",
};

/** Status → badge tone. Sage is work you can do; brown is waiting on time. */
const STATUS_TONE: Record<RoastStatusValue, BadgeTone> = {
  DRAFT: "neutral",
  RESTING: "brown",
  READY: "sage",
  CUPPED: "neutral",
  ABORTED: "neutral",
};

export function RoastTable({ selectedRoastId = null }: { selectedRoastId?: string | null }) {
  const search = useSearch({ from: "/roasts" });
  const navigate = useNavigate({ from: "/roasts" });
  // Quick entry is state, not a route: the design opens it over whatever you
  // were doing and discards the draft on cancel. There is nothing in a
  // half-typed bean name worth putting in a URL. The state is shared rather
  // than local only because Home's identical button lives in another feature
  // — see quick-entry-intent.
  const quickEntry = useQuickEntryIntent();

  const { data, loading, error, reload, loadMore } = useRoastList({
    filter: toRoastFilter(search),
    sort: toRoastSort(search),
    first: 25,
  });

  const patch = (next: FilterValues) => {
    void navigate({
      search: (current) => ({ ...current, ...next }),
      replace: true,
    });
  };

  const cycleSort = (column: RoastSortField) => {
    const next = nextSortState({ sort: search.sort, dir: search.dir }, column);
    void navigate({
      search: (current) => ({ ...current, sort: next.sort, dir: next.dir }),
    });
  };

  const connection = data;

  if (error) return <AppErrorBoundary error={error} />;
  const rows = connection?.rows ?? [];
  const fields = toFilterFields(connection?.facets);

  return (
    <div>
      <PageHeader eyebrow="Production log" title="Roast log">
        <QuickEntryButton className="hidden min-[761px]:flex" />
      </PageHeader>

      {quickEntry.requested ? (
        <QuickEntry
          onDismiss={quickEntry.clear}
          // The design clears the status filter and the search box on save, so
          // the roast you just logged is visible instead of hidden behind
          // whatever you were looking at.
          //
          // Always the roast, whether or not a plan came with it. Saving is
          // not the same as being ready to roast — you might be planning three
          // batches ahead — so the run sheet stays one deliberate click away
          // rather than taking over the screen on save.
          onLogged={(roastId) => {
            void reload();
            const search = (current: Record<string, unknown>) => ({
              ...current,
              status: undefined,
              q: undefined,
            });
            if (!roastId) {
              void navigate({ to: "/roasts", search });
              return;
            }
            void navigate({
              to: "/roasts/$roastId",
              params: { roastId },
              search,
            });
          }}
        />
      ) : null}

      <div className="mb-10 max-w-[620px]">
        <p className="text-18 leading-[1.45] tracking-snug">
          Search and inspect every roast record.
        </p>
        <p className="mt-2.5 text-13 text-muted">
          Plan and actual stay separate. Nothing here is inferred from a curve.
        </p>
      </div>

      {/* Eyebrow only — the page title above already says "Roast log". */}
      <div className={selectedRoastId ? "grid overflow-hidden rule-hair min-[1440px]:grid-cols-[minmax(660px,1.05fr)_minmax(470px,.95fr)]" : ""}>
        <Section eyebrow="Search" className={selectedRoastId ? "mb-0 min-w-0 p-4" : ""}>
        <div className="relative flex flex-wrap items-center gap-2.5">
          <input
            value={search.q ?? ""}
            onChange={(event) => patch({ q: event.target.value || undefined })}
            placeholder="Search coffee, origin, roast number, roaster…"
            aria-label="Search roasts"
            className="min-w-0 flex-1 rule-hair bg-white px-3.5 py-3 text-14 outline-none focus:border-brown"
          />
          <FilterPopover fields={fields} values={search} onApply={patch} />
          {hasAnyFilter(search) ? (
            <button
              type="button"
              onClick={() => void navigate({ search: {}, replace: true })}
              className="cursor-pointer rule-hair px-3 py-2.5 font-mono text-10 whitespace-nowrap uppercase text-muted hover:border-ink hover:text-ink"
            >
              Clear all
            </button>
          ) : null}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <FilterTokens fields={fields} values={search} onChange={patch} />
        </div>

        <div className="mt-6 mb-2.5 flex items-center justify-between font-mono text-11 text-muted">
          <span>
            {connection
              ? `${connection.totalCount} / ${connection.unfilteredCount} roasts`
              : "…"}
          </span>
          <span>
            {search.sort
              ? `Sorted by ${search.sort} ${search.dir === "desc" ? "↓" : "↑"}`
              : "Sorted newest first"}
          </span>
        </div>

        {/* The one horizontally scrolling container on the page. The rule above
            the head is ink and 2px so the ledger reads as its own object even
            when it is scrolled halfway across. */}
        <div className="overflow-x-auto rule-t-heavy">
          <div
            className={`${LEDGER_GRID} rule-b-ink py-3 font-mono text-10 tracking-mono uppercase text-muted`}
          >
            <span className="text-brown">Roast</span>
            <SortHeader label="Date" column={SORTABLE["roasted"]!} search={search} onClick={cycleSort} />
            <SortHeader label="Green lot" column={SORTABLE["bean"]!} search={search} onClick={cycleSort} />
            <span>Process</span>
            <span>Roaster / batch</span>
            <span className="text-right">FC</span>
            <span className="text-right">Drop</span>
            <SortHeader label="DTR" column={SORTABLE["dtr"]!} search={search} onClick={cycleSort} align="right" />
            <SortHeader label="Cup" column={SORTABLE["cup"]!} search={search} onClick={cycleSort} align="right" />
            <span>Status</span>
            <span />
          </div>

          {loading && !data ? <RoutePending /> : null}

          {!loading && rows.length === 0 ? (
            <div className="grid min-h-[210px] place-content-center justify-items-center gap-2 py-10 text-center">
              {/* The query is quoted back: "nothing matches" is a different
                  sentence from "nothing matches THIS", and the second one tells
                  you where the typo is. */}
              <b className="text-16">
                {search.q
                  ? `No roasts match \u201C${search.q}\u201D`
                  : hasAnyFilter(search)
                    ? "No roasts match these filters"
                    : "No roasts yet"}
              </b>
              <span className="text-12 text-muted">
                {search.q || hasAnyFilter(search)
                  ? "No roasts match these filters."
                  : "Your roast history will appear here."}
              </span>
              <div className="mt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={quickEntry.request}
                  className="cursor-pointer rule-ink bg-ink px-3.5 py-2.5 text-11 font-bold text-paper hover:bg-brown-dark"
                >
                  Quick entry
                </button>
                {hasAnyFilter(search) ? (
                  <button
                    type="button"
                    onClick={() => void navigate({ search: {}, replace: true })}
                    className="cursor-pointer rule-ink px-3.5 py-2.5 text-11 font-bold"
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {rows.map((node) => {
            const meta = ROAST_STATUS_META[node.status as RoastStatusValue];
            const score = node.cupping?.total ?? null;

            return (
              <Link
                key={node.id}
                to="/roasts/$roastId"
                params={{ roastId: node.id }}
                // Carry the current filters into the detail route. Without this
                // the router drops them and coming back lands on an unfiltered
                // log — which is the failure §4 exists to prevent.
                search={true}
                resetScroll={false}
                className={`${LEDGER_GRID} rule-b-hair py-3.5 text-11 hover:bg-hover ${selectedRoastId === node.id ? "bg-nav shadow-[inset_4px_0_0_var(--color-brown)]" : ""}`}
              >
                <span className="font-mono">
                  <b className="block text-18 font-bold">{node.batch}</b>
                </span>
                <span className="font-mono text-muted">
                  {formatDayMonth(node.roastDate)}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <b className="truncate font-bold">{node.greenLot.name}</b>
                    {/* Lightweight, and only where it changes the reading: real
                        evidence carries no badge, because it is the baseline.
                        Anything that is NOT trustworthy evidence says so. */}
                    {node.sourceClassification !== "REAL_ARTIFACT" ? (
                      <SourceBadge source={node.sourceClassification} />
                    ) : null}
                  </span>
                  <small className="mt-1 block text-10 text-muted">
                    {node.greenLot.origin ?? EMPTY}
                  </small>
                </span>
                <span>{node.greenLot.process ?? EMPTY}</span>
                <span className="min-w-0">
                  <b className="block truncate font-bold">
                    {node.roaster?.name ?? EMPTY}
                  </b>
                  {/* The batch WEIGHT, not a profile name: the backend exposes
                      `machineBatchProfileId` but no human label for it, and
                      inventing one here would put a second name on the record
                      the planner reads. */}
                  <small className="mt-1 block font-mono text-10 text-muted">
                    {node.greenInGrams
                      ? formatGramsCompact(node.greenInGrams)
                      : EMPTY}
                  </small>
                </span>
                <span className="text-right font-mono">
                  {node.timing.firstCrackSeconds != null
                    ? formatClock(node.timing.firstCrackSeconds)
                    : EMPTY}
                </span>
                <span className="text-right font-mono">
                  {node.timing.dropSeconds != null
                    ? formatClock(node.timing.dropSeconds)
                    : EMPTY}
                </span>
                <span className="text-right font-mono text-muted">
                  {formatDtr(node.metrics.dtrPct)}
                </span>
                <span
                  className={`text-right font-mono text-15 font-bold ${scoreColorClass(score)}`}
                >
                  {score == null ? EMPTY : formatScore(score)}
                </span>
                <span className="flex flex-col items-start gap-1">
                  <Badge tone={STATUS_TONE[node.status as RoastStatusValue]}>
                    {meta.label}
                  </Badge>
                  {/* Promotion is a deliberate human act, never inferred from a
                      score — so it is its own mark, not a fifth status. */}
                  {node.isReference ? (
                    <Badge tone="sage">Reference</Badge>
                  ) : null}
                </span>
                <ChevronRight size={15} aria-hidden className="text-muted" />
              </Link>
            );
          })}
        </div>

        {connection?.pageInfo.hasNextPage ? (
          <div className="flex justify-center py-8">
            <button
              type="button"
              onClick={() => void loadMore()}
              className="cursor-pointer rule-ink px-5 py-3 text-11 font-bold uppercase hover:bg-hover"
            >
              Load more
            </button>
          </div>
        ) : null}
        </Section>
        {selectedRoastId ? (
          <div className="min-w-0 bg-[#f7f4ee] min-[1440px]:rule-l-ink">
            <MotionSwap motionKey={selectedRoastId} variant="panel">
              <RoastSummaryPanel roastId={selectedRoastId} />
            </MotionSwap>
          </div>
        ) : null}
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

type Facets = Record<string, { value: string; label: string; count: number }[]>;

/**
 * The filterable fields, and nothing the backend cannot actually filter on.
 *
 * The redesign's filter menu also lists MachineBatchProfile, cup goal, cupping
 * status and reference/decision. None of those are in `RoastListRequest.filter`
 * or in the facets the list endpoint returns, so they are NOT offered here — a
 * filter that silently narrows nothing is worse than an absent one. See the
 * migration notes; each needs a server-side facet before it can appear.
 *
 * There is deliberately no "Bean / lot" field: the log filters to a lot through
 * the search box, which is what the green-lot sheet's "See its roasts" writes.
 */
function toFilterFields(data: Facets | undefined): FilterField[] {
  const facets = data;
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
      // — the four words are a display decision the schema has no opinion
      // about.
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
