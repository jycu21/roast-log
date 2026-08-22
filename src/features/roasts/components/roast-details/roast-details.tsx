import { useState } from "react";
import { useQuery } from "@apollo/client/react";
import { Link } from "@tanstack/react-router";
import {
  RoastDetailQuery,
  RoastSiblingsQuery,
} from "../../graphql/roasts.graphql";
import {
  formatDevelopmentTime,
  formatDtr,
  formatWeightLoss,
} from "../../lib/roast-metrics";
import { RouteNotFound, RoutePending } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import {
  EMPTY,
  formatDayMonth,
  formatScore,
} from "../../../../shared/lib/format";
import {
  formatCelsius,
  formatClock,
  formatGrams,
} from "../../../../entities/measurement";
import { KEEP_THRESHOLD, MISS_THRESHOLD } from "../../../../entities/roast/score";

/**
 * The selected-roast pane, ported from the design's right-hand column.
 *
 * On desktop this is a 460px column beside the table, never an overlay — the
 * design keeps the roast visible while you scan the log, and that is the whole
 * point of the layout. Below `lg` the same markup becomes a full-screen sheet,
 * matching the design's mobile frame.
 *
 * Every derived number is read from the API (§6); nothing here recomputes a
 * saved roast.
 */
/**
 * Below `lg` the pane splits into two tabs, because a phone cannot show nine
 * metrics and a paragraph of tasting notes at once without one of them being
 * a scroll away from the thing it explains. Above `lg` both are simply
 * stacked and the tab bar is not rendered at all.
 */
type DetailTab = "roast" | "notes";

export function RoastDetails({ roastId }: { roastId: string }) {
  const [tab, setTab] = useState<DetailTab>("roast");
  const { data, loading, error } = useQuery(RoastDetailQuery, {
    variables: { id: roastId },
  });

  const roast = data?.roast;

  // Siblings drive both the comparison list and the rank line. Skipped until
  // the roast is loaded, since the lot slug is what identifies them.
  const siblings = useQuery(RoastSiblingsQuery, {
    variables: { lotSlug: roast?.greenLot.slug ?? "" },
    skip: !roast,
  });

  if (error) return <AppErrorBoundary error={error} />;
  if (loading && !data) return <RoutePending />;

  // An explicit id that resolves to nothing is a 404, not an empty pane. The
  // "nothing selected" state belongs to FirstRoastPane, which has no id to
  // fail on.
  if (!roast) {
    return (
      <RouteNotFound
        title="No such roast."
        detail={`Batch ${roastId} is not in the log. It may have been deleted.`}
      />
    );
  }

  const scored = (siblings.data?.roasts.edges ?? [])
    .map((edge) => edge.node)
    .filter(
      (node): node is typeof node & { cupping: { total: number } } =>
        node.cupping != null,
    )
    .sort((a, b) => b.cupping.total - a.cupping.total);

  const best = scored[0]?.cupping.total ?? 0;
  const average =
    scored.length > 0
      ? scored.reduce((sum, node) => sum + node.cupping.total, 0) / scored.length
      : 0;
  const mine = scored.find((node) => node.id === roast.id);
  const delta = mine ? mine.cupping.total - average : null;

  /**
   * Numbers, not a sentence. The old line spelled out "3 scored batches of
   * this lot · avg 84.42 · this one +2.58", which is the same three figures
   * wrapped in words that are identical on every roast — so they carry no
   * information and cost a line of width the pane does not have.
   *
   * Reads "3 · avg 84.42 · +2.58": how many, what they average, where this one
   * sits against it.
   */
  const beanRank =
    scored.length === 0
      ? "not scored yet"
      : [
          `${scored.length}`,
          `avg ${average.toFixed(2)}`,
          delta === null
            ? null
            : `${delta >= 0 ? "+" : "−"}${Math.abs(delta).toFixed(2)}`,
        ]
          .filter(Boolean)
          .join(" · ");

  /**
   * The roast as it happened, left to right.
   *
   * The old grid was fourteen equal cells in no particular order — charge sat
   * beside turning point, but drop temp was two rows below drop, and weights
   * were mixed in with times. Reading it meant hunting.
   *
   * Now the first band is the TIMELINE: every phase in the order it arrives,
   * each carrying its own clock and bead temperature together, because "first
   * crack at 8:31 and 196°C" is one fact rather than two cells that happen to
   * be adjacent.
   */
  const timeline: { label: string; value: string; sub?: string }[] = [
    {
      label: "Charge",
      // Charge has no clock — it IS the clock's zero.
      value: roast.chargeTempC != null ? formatCelsius(roast.chargeTempC) : EMPTY,
    },
    {
      label: "Turn pt",
      value:
        roast.turningPointSeconds != null
          ? formatClock(roast.turningPointSeconds)
          : EMPTY,
      sub:
        roast.turningPointTempC != null
          ? formatCelsius(roast.turningPointTempC)
          : undefined,
    },
    {
      label: "Dry end",
      value: roast.dryEndSeconds != null ? formatClock(roast.dryEndSeconds) : EMPTY,
    },
    {
      label: "First crack",
      value:
        roast.firstCrackSeconds != null
          ? formatClock(roast.firstCrackSeconds)
          : EMPTY,
      sub:
        roast.firstCrackTempC != null
          ? formatCelsius(roast.firstCrackTempC)
          : undefined,
    },
    {
      label: "Drop",
      value: roast.dropSeconds != null ? formatClock(roast.dropSeconds) : EMPTY,
      sub: roast.dropTempC != null ? formatCelsius(roast.dropTempC) : undefined,
    },
  ];

  /** What the roast produced, rather than when it happened. */
  const outcome: { label: string; value: string }[] = [
    { label: "Dev time", value: formatDevelopmentTime(roast.developmentSeconds) },
    { label: "DTR", value: formatDtr(roast.dtrPct) },
    { label: "Green in", value: roast.greenInGrams != null ? formatGrams(roast.greenInGrams) : EMPTY },
    { label: "Roasted out", value: roast.roastedOutGrams != null ? formatGrams(roast.roastedOutGrams) : EMPTY },
    { label: "Weight loss", value: formatWeightLoss(roast.weightLossPct) },
  ];

  return (
    <div className="flex flex-col">
      {/* The header's right slot was empty while the score sat two screens
          down, under the metrics. It is the first thing you want to know about
          a cupped roast, so it moved up here — and the batch/roaster line means
          neither needs a cell in the grid below. */}
      <div className="grid grid-cols-1 items-start gap-4 rule-b-ink px-6 pt-5.5 pb-5 @[620px]:grid-cols-[1fr_auto] lg:pr-10 lg:pl-6.5">
        <div className="flex flex-col gap-2.5">
        <span className="text-9 font-semibold tracking-caps-lg uppercase text-muted">
          Batch {roast.batch} · {formatDayMonth(roast.roastDate)}
          {roast.roaster ? ` · ${roast.roaster.name}` : ""}
        </span>
        <span className="text-30 leading-[1.02] font-bold tracking-heading">
          {roast.greenLot.name}
        </span>
        <span className="text-15 font-medium tracking-[0.01em] text-brass">
          {roast.greenLot.origin ?? EMPTY} — {roast.greenLot.process ?? EMPTY}
        </span>
        <div className="flex gap-2 pt-2">
          <Link
            to="/roasts/$roastId/edit"
            params={{ roastId: roast.id }}
            search={true}
            resetScroll={false}
            className="cursor-pointer rule-ink px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase hover:bg-ink hover:text-paper"
          >
            Edit roast details
          </Link>
          <Link
            to="/roasts/$roastId/cupping"
            params={{ roastId: roast.id }}
            search={true}
            resetScroll={false}
            className="cursor-pointer rule-ink bg-signal px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase"
          >
            Record cupping
          </Link>
          {/* Reading the sheet should not mean opening the edit form. It is a
              document you follow at the machine, not a thing you change. */}
          <Link
            to="/roasts/$roastId/run-sheet"
            params={{ roastId: roast.id }}
            search={true}
            resetScroll={false}
            className="cursor-pointer border border-brass px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase text-brass hover:bg-brass hover:text-paper"
          >
            Run sheet
          </Link>
        </div>
        </div>

        {roast.cupping ? (
          <div className="flex flex-col items-start gap-2 @[620px]:items-end @[620px]:text-right">
            <span className="text-9 font-semibold tracking-caps-lg uppercase text-muted">
              Cupping score · SCA 100-pt
            </span>
            <span className="bg-signal px-3 py-1.5 font-mono text-22 font-semibold tracking-snug">
              {formatScore(roast.cupping.total)}
            </span>
            <span className="font-mono text-11 text-muted">{beanRank}</span>
            <span className="flex flex-wrap gap-3 text-9 font-semibold tracking-label uppercase @[620px]:justify-end">
              <span className="text-brass">■ {KEEP_THRESHOLD}+ keep</span>
              <span className="text-ink">■ {MISS_THRESHOLD}–86.75</span>
              <span className="text-dim">■ under {MISS_THRESHOLD}</span>
            </span>
          </div>
        ) : null}
      </div>

      <div className="rule-b-ink px-6 py-5 lg:pr-10 lg:pl-6.5">
        <div className="relative flex aspect-16/10 items-end rule-ink curve-hatch p-2.5">
          <span className="absolute top-0 left-0 bg-ink px-2 py-1 text-9 font-semibold tracking-caps uppercase text-paper">
            Roast curve
          </span>
          {roast.curvePhotoUrl ? (
            <img
              src={roast.curvePhotoUrl}
              alt={`Roast curve for batch ${roast.batch}`}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <span className="font-mono text-10 text-muted">
              IMG_{roast.batch}_CURVE.JPG
            </span>
          )}
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Roast detail"
        className="grid grid-cols-2 rule-b-ink lg:hidden"
      >
        {(
          [
            ["roast", "Roast metrics"],
            ["notes", "Tasting notes"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`cursor-pointer rule-r-soft bg-transparent px-2 pt-3.25 pb-2.75 text-10 font-semibold tracking-label-lg uppercase last:border-r-0 ${
              tab === key ? "rule-b-tab text-ink" : "rule-b-tab-off text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className={`${tab === "roast" ? "block" : "hidden"} lg:block`}>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-3.5 rule-b px-6 pt-4 pb-4 @[440px]:grid-cols-3 @[660px]:grid-cols-5 lg:pr-10 lg:pl-6.5">
          {timeline.map((phase) => (
            <div key={phase.label} className="flex flex-col gap-0.5">
              <dt className="text-8 font-semibold tracking-caps uppercase text-muted">
                {phase.label}
              </dt>
              <dd className="font-mono text-14">{phase.value}</dd>
              {/* The bead temperature belongs to the phase above it, not to a
                  cell of its own three columns away. */}
              {phase.sub ? (
                <dd className="font-mono text-11 text-muted">{phase.sub}</dd>
              ) : null}
            </div>
          ))}
        </dl>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-3.5 rule-b-ink px-6 pt-3.5 pb-4.5 @[440px]:grid-cols-3 @[660px]:grid-cols-5 lg:pr-10 lg:pl-6.5">
          {outcome.map((metric) => (
            <div key={metric.label} className="flex flex-col gap-0.5">
              <dt className="text-8 font-semibold tracking-caps uppercase text-muted">
                {metric.label}
              </dt>
              <dd className="font-mono text-14">{metric.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {roast.cupping ? (
        <div className="flex flex-col">
          {/* The score itself now lives in the header; this section is just
              the batch comparison it belongs beside. */}
          <div className="flex flex-col gap-3 px-6 pt-5 pb-4 lg:pr-10 lg:pl-6.5">
            <span className="text-9 font-semibold tracking-caps-lg uppercase text-muted">
              Same bean, other batches
            </span>
            {scored.map((node) => (
              <Link
                key={node.id}
                to="/roasts/$roastId"
                params={{ roastId: node.id }}
                search={true}
                resetScroll={false}
                className={`grid grid-cols-[42px_1fr_62px_56px] items-center gap-2 rule-b-hair py-2.5 font-mono text-12 hover:bg-surface ${
                  node.id === roast.id ? "text-ink" : "text-muted"
                }`}
              >
                <span>{node.batch}</span>
                <span className="relative block h-1.5 bg-track">
                  <span
                    className={`absolute inset-y-0 left-0 block ${
                      node.cupping.total === best ? "bg-brass" : "bg-bar"
                    }`}
                    style={{
                      width: `${Math.min(100, Math.max(0, ((node.cupping.total - 80) / 10) * 100)).toFixed(1)}%`,
                    }}
                  />
                </span>
                <span className="text-right">{formatDtr(node.dtrPct)}</span>
                <span className="text-right font-semibold">
                  {formatScore(node.cupping.total)}
                </span>
              </Link>
            ))}
          </div>

          <div
            className={`flex-col gap-3 px-6 pt-5 pb-7 lg:flex lg:pr-10 lg:pl-6.5 ${
              tab === "notes" ? "flex" : "hidden"
            }`}
          >
            {roast.notes ? (
              <span className="text-13 leading-[1.5] text-pretty">
                {roast.notes}
              </span>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {roast.tastingNotes.map((note) => (
                <span
                  key={note}
                  className="rule-ink px-2 py-1 text-9 font-semibold tracking-label-md uppercase"
                >
                  {note}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-start justify-center gap-3.5 px-6 py-7.5 lg:pr-10 lg:pl-6.5">
          <span className="text-22 font-bold tracking-snug text-brass">
            Not cupped yet.
          </span>
          {roast.notes ? (
            <span className="max-w-[300px] text-13 leading-[1.5] text-pretty">
              {roast.notes}
            </span>
          ) : null}
          <Link
            to="/roasts/$roastId/cupping"
            params={{ roastId: roast.id }}
            search={true}
            resetScroll={false}
            className="cursor-pointer bg-signal px-5.5 py-3.5 text-11 font-semibold tracking-label-lg uppercase"
          >
            Record cupping score
          </Link>
        </div>
      )}
    </div>
  );
}
