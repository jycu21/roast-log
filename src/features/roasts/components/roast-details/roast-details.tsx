import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRoastDetail } from "../../hooks/use-roast-api";
import { ApiRequestError } from "../../../../shared/api/client";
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
import { formatGrams } from "../../../../entities/measurement";
import { KEEP_THRESHOLD, MISS_THRESHOLD } from "../../../../entities/roast/score";
import { useRoastReview } from "../../hooks/use-roast-review";
import { WhatHappened } from "./what-happened";
import { CupSection } from "./cup-section";
import { NextSection } from "./next-section";
import { PlanSection } from "./plan-section";
import { api } from "../../../../shared/api/client";
import type {
  DeferredWorkItemKind,
  ExperimentConclusion,
  RoastMilestone,
} from "../../../../shared/api/contracts";
import type { SourceClassification } from "../../../../entities/roast/source-classification";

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
  const record = useRoastReview(roastId);
  const detail = useRoastDetail(roastId);
  const [busy, setBusy] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);

  /**
   * Every deferred write goes through here.
   *
   * A failure must leave the roast exactly as it was: nothing is written
   * optimistically, the error is reported in place, and the roaster can try
   * again or walk away without losing what was already saved.
   */
  const write = (run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setWriteError(null);
    void run()
      // Both, because these writes cross the two reads: an attestation changes
      // the roast's own classification, and an artifact changes its review.
      .then(() => Promise.all([record.reload(), detail.reload()]))
      .catch((reason: unknown) => {
        setWriteError(
          reason instanceof Error ? reason.message : "That could not be saved.",
        );
      })
      .finally(() => setBusy(false));
  };

  /**
   * A milestone nobody marked at the time.
   *
   * Posted as ENTERED_AFTERWARD, always. Recovering a forgotten crack is
   * normal and expected, but the record must never imply somebody watched it
   * happen — `occurredAt` is reconstructed from the charge, and the capture
   * source says where the number came from.
   */
  const addMissing = (milestone: RoastMilestone, atSeconds: number) =>
    write(async () => {
      const charge = record.events.find((event) => event.milestone === "CHARGE");
      if (!charge || charge.occurredAt === null)
        throw new Error("This roast has no observed charge to measure from.");
      const occurredAt = new Date(
        Date.parse(charge.occurredAt) + atSeconds * 1000,
      ).toISOString();
      return api.recordRoastEvent(roastId, {
        milestone,
        occurredAt,
        captureSource: "ENTERED_AFTERWARD",
      });
    });

  /** Correcting a time. The service re-derives every dependent offset. */
  const correctEvent = (eventId: string, atSeconds: number) =>
    write(async () => {
      const charge = record.events.find((event) => event.milestone === "CHARGE");
      if (!charge || charge.occurredAt === null)
        throw new Error("This roast has no observed charge to measure from.");
      const occurredAt = new Date(
        Date.parse(charge.occurredAt) + atSeconds * 1000,
      ).toISOString();
      return api.correctRoastEvent(roastId, eventId, { occurredAt });
    });

  const concludeExperiment = (
    conclusion: ExperimentConclusion,
    taskId: string | null,
  ) =>
    write(() => {
      const experiment = record.review?.experiment;
      if (!experiment) throw new Error("This roast has no experiment.");
      return api.concludeExperiment(experiment.id, {
        conclusion,
        ...(taskId ? { taskId } : {}),
      });
    });

  /**
   * The curve screenshot, uploaded for real.
   *
   * Nothing is shown as attached until the server says it is stored: an
   * optimistic row here would be a roaster believing they had a picture of a
   * roast they cannot re-photograph.
   */
  const attachCurve = (file: File) =>
    write(() => api.attach(roastId, file, { kind: "CURVE_SCREENSHOT" }));

  /** Saying what this record IS. Never a side effect of any other save. */
  const attestSource = (
    classification: SourceClassification,
    note: string | null,
  ) => write(() => api.attestRoastSource(roastId, { classification, note }));

  /** Postponing something because the roaster said so, with their own date. */
  const defer = (kind: DeferredWorkItemKind, actionableAt: string | null) =>
    write(() => api.createWorkItem({ kind, roastId, actionableAt }));

  const { data: roast, loading, error } = detail;

  if (error instanceof ApiRequestError && error.status === 404)
    return (
      <RouteNotFound
        title="No such roast."
        detail={`Batch ${roastId} is not in the log. It may have been deleted.`}
      />
    );
  if (error) return <AppErrorBoundary error={error} />;
  if (loading && !roast) return <RoutePending />;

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

  const scored = [roast, ...roast.siblings]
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

  const baselineRoastId = record.review?.experiment?.baselineRoastId ?? null;
  const baselineLabel =
    baselineRoastId === null
      ? null
      : (() => {
          const found = roast.siblings.find((node) => node.id === baselineRoastId);
          return found ? `batch ${found.batch}` : null;
        })();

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
  /** What the roast produced, rather than when it happened. */
  const outcome: { label: string; value: string }[] = [
    { label: "Dev time", value: formatDevelopmentTime(roast.metrics.developmentSeconds) },
    { label: "DTR", value: formatDtr(roast.metrics.dtrPct) },
    { label: "Green in", value: roast.greenInGrams != null ? formatGrams(roast.greenInGrams) : EMPTY },
    { label: "Roasted out", value: roast.roastedOutGrams != null ? formatGrams(roast.roastedOutGrams) : EMPTY },
    { label: "Weight loss", value: formatWeightLoss(roast.metrics.weightLossPct) },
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
        <span className="text-15 font-medium tracking-[0.01em] text-brown">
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
            className="cursor-pointer rule-ink bg-surface px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase"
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
            className="cursor-pointer border border-brown px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase text-brown hover:bg-brown-dark hover:text-paper"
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
            <span className="bg-surface px-3 py-1.5 font-mono text-22 font-semibold tracking-snug">
              {formatScore(roast.cupping.total)}
            </span>
            <span className="font-mono text-11 text-muted">{beanRank}</span>
            <span className="flex flex-wrap gap-3 text-9 font-semibold tracking-label uppercase @[620px]:justify-end">
              <span className="text-brown">■ {KEEP_THRESHOLD}+ keep</span>
              <span className="text-ink">■ {MISS_THRESHOLD}–86.75</span>
              <span className="text-dim">■ under {MISS_THRESHOLD}</span>
            </span>
          </div>
        ) : null}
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
        <PlanSection
          plan={roast.plan ?? null}
          machineName={roast.roaster?.name ?? null}
          profileLabel={roast.machineBatchProfileId}
          experiment={record.review?.experiment ?? null}
        />

        <dl className="grid grid-cols-2 gap-x-3 gap-y-3.5 rule-t-hair px-6 pt-3.5 pb-4.5 @[440px]:grid-cols-3 @[660px]:grid-cols-5 lg:pr-10 lg:pl-6.5">
          {outcome.map((metric) => (
            <div key={metric.label} className="flex flex-col gap-0.5">
              <dt className="text-8 font-semibold tracking-caps uppercase text-muted">
                {metric.label}
              </dt>
              <dd className="font-mono text-14">{metric.value}</dd>
            </div>
          ))}
        </dl>

        <WhatHappened
          events={record.events}
          plan={roast.plan ?? null}
          stored={{ dryEndSeconds: roast.dryEndSeconds }}
          attachments={record.review?.attachments ?? []}
          curvePhotoUrl={roast.curvePhotoUrl ?? null}
          source={record.review?.outcome.sourceClassification ?? null}
          onAddMissing={addMissing}
          onCorrect={correctEvent}
          onAttach={attachCurve}
          onAttest={attestSource}
          busy={busy}
          error={writeError ?? record.error}
        />
      </div>

      <div className={`${tab === "notes" ? "block" : "hidden"} lg:block`}>
        <CupSection
          outcome={record.review?.outcome ?? null}
          colours={record.review?.colours ?? []}
          comparisons={record.review?.comparisons ?? []}
          roastId={roast.id}
          cuppingTotal={roast.cupping?.total ?? null}
        />

        {scored.length > 0 ? (
          <div className="flex flex-col gap-3 rule-t-hair px-6 pt-4 pb-4 lg:pr-10 lg:pl-6.5">
            <span className="text-9 font-semibold tracking-caps uppercase text-muted">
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
                      node.cupping.total === best ? "bg-brown" : "bg-bar"
                    }`}
                    style={{
                      width: `${Math.min(100, Math.max(0, ((node.cupping.total - 80) / 10) * 100)).toFixed(1)}%`,
                    }}
                  />
                </span>
                <span className="text-right">{formatDtr(node.metrics.dtrPct)}</span>
                <span className="text-right font-semibold">
                  {formatScore(node.cupping.total)}
                </span>
              </Link>
            ))}
          </div>
        ) : null}

        <NextSection
          roastId={roast.id}
          workItems={record.review?.workItems ?? []}
          experiment={record.review?.experiment ?? null}
          // Named from the roasts already in hand rather than fetched: this is
          // a label, and one more request for a batch number is not worth it.
          baselineLabel={baselineLabel}
          onConclude={concludeExperiment}
          onDefer={defer}
          concluding={busy}
          error={writeError}
        />
      </div>
    </div>
  );
}
