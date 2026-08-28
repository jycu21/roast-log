import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@apollo/client/react";
import { WorkListQuery } from "../graphql/worklist.graphql";
import { PageHeader } from "../../../shared/ui/page-header";
import { useQuickEntryIntent } from "../../../shared/nav/quick-entry-intent";
import { RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import {
  EMPTY,
  formatPercent,
  formatScore,
  formatWeekdayDate,
} from "../../../shared/lib/format";
import { scoreColorClass, KEEP_THRESHOLD } from "../../../entities/roast/score";
import { AttentionBand } from "./attention-band";
import { MobileBoard } from "./mobile-board";
import { DeferredWork } from "./deferred-work";
import { useDeferredWork } from "../hooks/use-deferred-work";
import { useRecentlyCupped } from "../hooks/use-recently-cupped";

/**
 * The Todo tab, ported from the design's three-column board plus the two
 * summary panels beneath it.
 *
 * Columns are the server's `WorkItemKind`, not a client-side partition of roast
 * status. If the backend later decides a roast rested long enough to be cupped,
 * this page follows without a frontend change.
 *
 * The board answers "what do I do next"; the panels under it answer "how is
 * this going". Both live here because that is the one page you open standing in
 * the roastery with nothing in your hands yet.
 */

/**
 * `signal` marks the ready-to-cup column, which the design fills yellow — the
 * only coloured panel on the page, because it is the only column with work you
 * can do this minute. Its rules and secondary text darken to stay legible on it.
 */
const COLUMNS = [
  { kind: "ADD_DETAILS", label: "Needs details", signal: false },
  { kind: "WAIT", label: "Resting", signal: false },
  { kind: "CUP_NOW", label: "Ready to cup", signal: true },
] as const;

export function Worklist() {
  const { data, loading, error } = useQuery(WorkListQuery);
  // Deferred work comes over REST, beside the GraphQL board rather than inside
  // it: these are things that happen LATER, and the board is about now.
  const deferred = useDeferredWork();
  // A roast list, from the endpoint that owns roast lists.
  const recentlyCupped = useRecentlyCupped();
  const navigate = useNavigate();
  // The design puts the same Log roast button on this page and on the log, both
  // opening the same overlay. The overlay belongs to the roasts feature and
  // features do not import each other (§2), so this raises the intent and goes
  // to the page that owns the form.
  const quickEntry = useQuickEntryIntent();

  if (error) return <AppErrorBoundary error={error} />;

  const items = data?.workItems ?? [];

  // Shared by the desktop band and the mobile board, which differ in layout
  // rather than in what they show.
  const cupReferences = (data?.attention.cupReferenceRoasts ?? []).map(
    (roast) => ({
      id: roast.id,
      batch: roast.batch,
      lotName: roast.greenLot.name,
      roastDate: roast.roastDate,
      dtrPct: roast.dtrPct,
      execution: roast.execution,
      cuppingVerdict: roast.cuppingVerdict,
    }),
  );
  const rechecks = (data?.attention.recheckTolerance ?? []).map((row) => ({
    lotId: row.greenLot.id,
    lotName: row.greenLot.name,
    missedCount: row.missedCount,
    worstDryDeltaSeconds: row.worstDryDeltaSeconds,
  }));
  const recent = recentlyCupped.rows;
  const lots = data?.greenLots ?? [];
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div>
      <PageHeader eyebrow={formatWeekdayDate(today)} title="Todo">
        {/* The count is the mobile masthead's right-hand slot; the button is
            the desktop one. On a phone the design puts "+ Log roast" at the
            foot of the ROAST LOG instead, where the thumb already is. */}
        <span className="font-mono text-11 text-muted lg:hidden">
          {items.length} open
        </span>
        <button
          type="button"
          onClick={() => {
            quickEntry.request();
            void navigate({ to: "/roasts" });
          }}
          className="hidden cursor-pointer bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brass lg:block"
        >
          Log roast
        </button>
      </PageHeader>

      {loading && !data ? <RoutePending /> : null}

      <div
        data-layout="board-desktop"
        className="hidden rule-b-heavy lg:grid lg:grid-cols-3"
      >
        {COLUMNS.map((column) => {
          const columnItems = items.filter((item) => item.kind === column.kind);

          return (
            <section
              key={column.kind}
              // Stacked on mobile, so each column needs a rule under it; side
              // by side on md, where the vertical rule does that job instead.
              className={`flex flex-col rule-r-ink rule-b-hair last:border-r-0 md:border-b-0 ${
                column.signal ? "bg-signal" : "bg-transparent"
              }`}
            >
              <div className="flex items-baseline justify-between px-6 pt-4.5 pb-3.5 sm:px-10">
                <h2 className="text-10 font-semibold tracking-caps-lg uppercase">
                  {column.label}
                </h2>
                <span className="font-mono text-22 font-semibold">
                  {columnItems.length}
                </span>
              </div>

              {columnItems.length === 0 ? (
                <p
                  className={`px-6 py-5 font-mono text-12 sm:px-10 ${
                    column.signal
                      ? "rule-t-signal text-signal-ink"
                      : "rule-t-hair text-dim"
                  }`}
                >
                  Nothing here.
                </p>
              ) : null}

              {columnItems.map((item) => (
                <Link
                  key={item.id}
                  to={
                    item.kind === "CUP_NOW"
                      ? "/roasts/$roastId/cupping"
                      : "/roasts/$roastId"
                  }
                  params={{ roastId: item.roast.id }}
                  className={`grid grid-cols-[34px_1fr] items-baseline gap-2.5 px-6 py-3 sm:px-10 ${
                    column.signal ? "rule-t-signal" : "rule-t-hair hover:bg-surface"
                  }`}
                >
                  <span
                    className={`font-mono text-12 ${
                      column.signal ? "text-signal-ink" : "text-muted"
                    }`}
                  >
                    {item.roast.batch}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-14 font-semibold">
                      {item.roast.greenLot.name}
                    </span>
                    {/* The note is the server's sentence about why this roast
                        is here — "Rested 6 days · put it on the table". The
                        design carries nothing else in the row: a date and a
                        machine name answer questions you are not asking while
                        deciding what to do next. */}
                    <span
                      className={`text-11 ${
                        column.signal ? "text-signal-ink" : "text-muted"
                      }`}
                    >
                      {item.note}
                    </span>
                  </span>
                </Link>
              ))}
            </section>
          );
        })}
      </div>

      {!loading && items.length === 0 ? (
        <p className="px-6 py-16 text-center font-mono text-13 text-dim sm:px-10">
          Everything is cupped. Go roast something.
        </p>
      ) : null}

      <MobileBoard
        items={items.map((item) => ({
          id: item.id,
          kind: item.kind,
          roastId: item.roast.id,
          batch: item.roast.batch,
          lotName: item.roast.greenLot.name,
          note: item.note,
        }))}
        cupReferenceRoasts={cupReferences}
        recheckTolerance={rechecks}
      />

      <DeferredWork items={deferred.items} />

      <div data-layout="attention-desktop" className="hidden lg:block">
      <AttentionBand
        cupReferenceRoasts={cupReferences}
        recheckTolerance={rechecks}
      />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2">
        <section
          aria-labelledby="recently-cupped"
          className="flex flex-col gap-3.5 rule-r-ink px-6 pt-6 pb-7.5 sm:pl-10 md:border-b-0"
        >
          <h2
            id="recently-cupped"
            className="text-10 font-semibold tracking-caps-lg uppercase text-muted"
          >
            Recently cupped
          </h2>
          {recent.map((node) => (
            <Link
              key={node.id}
              to="/roasts/$roastId"
              params={{ roastId: node.id }}
              className="grid grid-cols-[34px_1fr_70px_62px] items-center gap-2.5 rule-b-hair py-2.25 hover:bg-surface"
            >
              <span className="font-mono text-12 text-muted">{node.batch}</span>
              <span className="text-14 font-semibold">
                {node.greenLot.name}
              </span>
              <span className="text-right font-mono text-12 text-muted">
                {node.metrics.dtrPct == null
                  ? EMPTY
                  : formatPercent(node.metrics.dtrPct)}
              </span>
              <span
                className={`text-right font-mono text-16 font-semibold ${scoreColorClass(
                  node.cupping?.total ?? null,
                )}`}
              >
                {node.cupping ? formatScore(node.cupping.total) : EMPTY}
              </span>
            </Link>
          ))}
          {recent.length === 0 ? (
            <p className="font-mono text-12 text-dim">Nothing scored yet.</p>
          ) : null}
        </section>

        <section
          aria-labelledby="average-by-lot"
          className="flex flex-col gap-3.5 px-6 pt-6 pb-7.5 sm:pr-10"
        >
          <h2
            id="average-by-lot"
            className="text-10 font-semibold tracking-caps-lg uppercase text-muted"
          >
            Average score by lot
          </h2>
          {lots.map((lot) => {
            const average = lot.stats.averageScore;
            // 80–90 window, clamped. On an SCA scale that starts at zero every
            // specialty coffee is a nearly-full bar, which answers nothing.
            const barPct =
              average == null
                ? 0
                : Math.min(100, Math.max(0, ((average - 80) / 10) * 100));

            return (
              <div
                key={lot.id}
                className="grid grid-cols-[1fr_120px_56px] items-center gap-3 rule-b-hair py-2.25"
              >
                <span className="text-14 font-semibold">{lot.name}</span>
                <span className="relative block h-2 bg-track">
                  <span
                    className={`absolute inset-y-0 left-0 block ${
                      average != null && average >= KEEP_THRESHOLD
                        ? "bg-brass"
                        : "bg-bar"
                    }`}
                    style={{ width: `${barPct.toFixed(1)}%` }}
                  />
                </span>
                <span className="text-right font-mono text-14">
                  {average == null ? EMPTY : formatScore(average)}
                </span>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
