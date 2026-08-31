import { Link } from "@tanstack/react-router";
import { ArrowRight, Image } from "lucide-react";
import { formatClock, formatSigned, parseClock } from "../../../../entities/measurement";
import { CUP_GOAL_META, type CupGoalValue } from "../../../../entities/roast/cup-goal";
import { ROAST_STATUS_META, type RoastStatusValue } from "../../../../entities/roast/status";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import { EMPTY, formatDayMonth, formatPercent, formatScore } from "../../../../shared/lib/format";
import { Badge, type BadgeTone } from "../../../../shared/ui/badge";
import { RoutePending } from "../../../../shared/ui/route-states";
import { useRoastDetail } from "../../hooks/use-roast-api";
import { useRoastReview } from "../../hooks/use-roast-review";
import { describeAppliedChange } from "../../lib/applied-change";
import { planBasis } from "../../lib/plan-basis";

const STATUS_TONE: Record<RoastStatusValue, BadgeTone> = {
  DRAFT: "neutral",
  RESTING: "brown",
  READY: "sage",
  CUPPED: "neutral",
  ABORTED: "neutral",
};

export function RoastSummaryPanel({ roastId }: { roastId: string }) {
  const detail = useRoastDetail(roastId);
  const record = useRoastReview(roastId);

  if (detail.error) return <AppErrorBoundary error={detail.error} />;
  if (detail.loading || !detail.data) return <RoutePending />;

  const roast = detail.data;
  const outcome = record.review?.outcome ?? null;
  const descriptive = outcome?.descriptive ?? null;
  const preference = outcome?.preference ?? null;
  const resolution = roast.savedPlan?.resolution ?? null;
  const basis = planBasis(resolution);
  const intentionalChange =
    record.review?.experiment?.intendedChange ??
    (resolution?.appliedChange ? describeAppliedChange(resolution.appliedChange) : null);
  const status = roast.status as RoastStatusValue;
  const plan = summaryPlan(roast);
  const firstCrack = roast.timing.firstCrackSeconds;
  const drop = roast.timing.dropSeconds;
  const hasRoastMeasurements = [
    roast.metrics.totalSeconds,
    roast.dryEndSeconds,
    firstCrack,
    roast.metrics.developmentSeconds,
    drop,
    roast.metrics.dtrPct,
    roast.metrics.deltaBtC,
    roast.metrics.weightLossPct,
  ].some((value) => value !== null);
  const hasTemperatures = [
    roast.chargeTempC,
    roast.dryEndTempC,
    roast.firstCrackTempC,
    roast.dropTempC,
  ].some((value) => value !== null);

  const comparison = comparisonRows(roast);
  const attachment = record.review?.attachments.find(
    (item) => item.kind === "CURVE_SCREENSHOT" || item.kind === "ROAST_IMAGE",
  );

  return (
    <aside className="min-w-0 bg-[#f7f4ee] p-4 sm:p-5 min-[1440px]:rule-l-ink" aria-label={`Roast ${roast.batch} summary`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-9 font-bold tracking-eyebrow uppercase text-muted">
            {roast.greenLot.name} · Roast {roast.batch} · {formatDayMonth(roast.roastDate)}
          </p>
          <h2 className="mt-2 text-30 font-bold tracking-title">Roast {roast.batch}</h2>
          <p className="mt-1 text-10 text-muted">
            {[roast.roaster?.name, profileName(roast.machineBatchProfileId), roast.greenLot.process, roast.greenLot.origin]
              .filter(Boolean)
              .join(" · ") || EMPTY}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={STATUS_TONE[status]}>{ROAST_STATUS_META[status].label}</Badge>
          {roast.isReference ? <Badge tone="sage">Reference</Badge> : null}
        </div>
      </div>

      {plan || basis || intentionalChange ? (
        <dl className="mt-4 grid border-y border-hair sm:grid-cols-[.8fr_1.25fr_1.25fr]">
          <Fact label="Cup goal" value={plan ? CUP_GOAL_META[plan.cupGoal as CupGoalValue]?.label ?? plan.cupGoal : EMPTY} />
          <Fact label="Basis" value={basis ? `${basis.headline} · ${basis.detail}` : EMPTY} />
          <Fact label="Intentional change" value={intentionalChange ?? EMPTY} />
        </dl>
      ) : (
        <p className="mt-4 border-y border-hair py-3 text-11 text-muted">No accepted plan.</p>
      )}

      <PanelSection label="Roast">
        {hasRoastMeasurements ? (
          <>
            <div className="grid grid-cols-2 border-t border-l border-hair sm:grid-cols-5">
              <Metric label="Total" value={roast.metrics.totalSeconds == null ? EMPTY : formatClock(roast.metrics.totalSeconds)} />
              <Metric label="Dry end" value={roast.dryEndSeconds == null ? EMPTY : formatClock(roast.dryEndSeconds)} />
              <Metric label="First crack" value={firstCrack == null ? EMPTY : formatClock(firstCrack)} />
              <Metric label="Development" value={roast.metrics.developmentSeconds == null ? EMPTY : formatClock(roast.metrics.developmentSeconds)} />
              <Metric label="Drop" value={drop == null ? EMPTY : formatClock(drop)} />
            </div>
            <div className="mt-2 grid grid-cols-2 border-t border-l border-hair sm:grid-cols-3">
              <Metric label="DTR" value={roast.metrics.dtrPct == null ? EMPTY : formatPercent(roast.metrics.dtrPct)} />
              <Metric label="FC → Drop ΔBT" value={roast.metrics.deltaBtC == null ? EMPTY : `${formatSigned(roast.metrics.deltaBtC)}°C`} />
              <Metric label="Weight loss" value={roast.metrics.weightLossPct == null ? EMPTY : formatPercent(roast.metrics.weightLossPct)} />
            </div>
          </>
        ) : (
          <p className="text-11 text-muted">No roast timings or outcome measurements recorded.</p>
        )}
      </PanelSection>

      <PanelSection label="Temperature">
        {hasTemperatures ? (
          <div className="grid grid-cols-2 border-t border-l border-hair sm:grid-cols-4">
            <Metric label="Charge" value={temperature(roast.chargeTempC)} />
            <Metric label="Dry" value={temperature(roast.dryEndTempC)} />
            <Metric label="First crack" value={temperature(roast.firstCrackTempC)} />
            <Metric label="Drop" value={temperature(roast.dropTempC)} />
          </div>
        ) : (
          <p className="text-11 text-muted">No temperatures recorded.</p>
        )}
      </PanelSection>

      <PanelSection label="Plan vs actual">
        {plan ? (
          <>
            <div className="grid grid-cols-[1.35fr_repeat(3,.75fr)] border-t border-ink font-mono text-9">
              {['', 'Plan', 'Actual', 'Δ'].map((label) => (
                <span key={label || 'phase'} className="border-b border-hair px-2 py-2 text-right font-bold uppercase text-muted first:text-left">{label}</span>
              ))}
              {comparison.map((row) => (
                <div key={row.label} className="col-span-4 grid grid-cols-subgrid border-b border-hair">
                  <span className="px-2 py-2 font-sans text-10">{row.label}</span>
                  <span className="px-2 py-2 text-right text-muted">{row.plan}</span>
                  <span className="px-2 py-2 text-right">{row.actual}</span>
                  <span className="px-2 py-2 text-right">{row.delta}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-9 text-muted">Deltas are stated neutrally, not graded.</p>
          </>
        ) : (
          <p className="text-11 text-muted">No accepted plan to compare.</p>
        )}
      </PanelSection>

      <PanelSection label="Cup">
        {roast.cupping || descriptive || preference ? (
          <div>
            <div className="flex items-end justify-between gap-3">
              <span className="font-mono text-26 font-bold">{roast.cupping ? formatScore(roast.cupping.total) : EMPTY}</span>
              <Badge tone={roast.cupping ? "brown" : "neutral"}>{roast.cupping ? "Cupped" : "Sensory review"}</Badge>
            </div>
            {descriptive?.flavourDescriptors.length ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {descriptive.flavourDescriptors.map((note) => <span key={note} className="rule-hair bg-white px-2 py-1 text-9">{note}</span>)}
              </div>
            ) : roast.tastingNotes.length ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {roast.tastingNotes.map((note) => <span key={note} className="rule-hair bg-white px-2 py-1 text-9">{note}</span>)}
              </div>
            ) : null}
            {descriptive?.notes ? <CupNote label="Sensory notes">{descriptive.notes}</CupNote> : null}
            {preference?.notes ? <CupNote label="Preference notes">{preference.notes}</CupNote> : null}
            <dl className="mt-3 grid gap-1 text-10">
              <Preference label="Black" value={preference?.worksForBlack} />
              <Preference label="Milk" value={preference?.worksForMilk} />
              <Preference label="Worth repeating" value={preference?.approvedForRepeat} />
              <Preference label="Reference state" value={roast.isReference} />
            </dl>
            {record.review?.experiment ? (
              <div className="mt-3 rule-hair bg-white p-2.5">
                <span className="font-mono text-8 font-bold tracking-label uppercase text-muted">Next decision / experiment</span>
                <b className="mt-1 block text-10">
                  {record.review.experiment.conclusion
                    ? record.review.experiment.conclusion.toLowerCase()
                    : "Conclusion pending"}
                  {record.review.experiment.conclusionNote ? ` · ${record.review.experiment.conclusionNote}` : ""}
                </b>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-11 text-muted">Not cupped yet.</p>
        )}
      </PanelSection>

      <PanelSection label="Roast artifact">
        {attachment?.contentUrl || roast.curvePhotoUrl ? (
          <a
            href={attachment?.contentUrl ?? roast.curvePhotoUrl ?? undefined}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-16 items-center justify-center gap-2 rule-dashed-muted bg-surface-soft text-10 text-muted hover:text-ink"
          >
            <Image size={16} aria-hidden /> Open {attachment?.fileName ?? "curve artifact"}
          </a>
        ) : (
          <div className="grid min-h-16 place-items-center rule-dashed-muted bg-surface-soft text-10 text-muted">No artifact attached</div>
        )}
      </PanelSection>

      {record.error ? <p className="mt-3 text-10 text-status-resting">{record.error}</p> : null}

      <Link
        to="/roasts/$roastId/review"
        params={{ roastId }}
        search={true}
        className="mt-4 flex min-h-10 items-center justify-center gap-2 bg-ink px-4 text-10 font-bold text-paper hover:bg-brown-dark"
      >
        Open full roast record <ArrowRight size={14} aria-hidden />
      </Link>
    </aside>
  );
}

function PanelSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 border-t-2 border-ink pt-3">
      <h3 className="mb-2 font-mono text-9 font-bold tracking-eyebrow uppercase text-muted">{label}</h3>
      {children}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-hair py-2 pr-3 sm:border-b-0">
      <dt className="font-mono text-7 font-bold tracking-label uppercase text-muted">{label}</dt>
      <dd className="mt-1 text-9 font-bold">{value}</dd>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-r border-b border-hair p-2">
      <span className="block font-mono text-7 font-bold tracking-label uppercase text-muted">{label}</span>
      <strong className="mt-1 block font-mono text-14">{value}</strong>
    </div>
  );
}

function CupNote({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <span className="font-mono text-7 font-bold tracking-label uppercase text-muted">{label}</span>
      <p className="mt-1 text-10">{children}</p>
    </div>
  );
}

function Preference({ label, value }: { label: string; value: boolean | null | undefined }) {
  return (
    <div className="grid grid-cols-[1fr_auto] border-b border-hair py-1">
      <dt className="text-muted">{label}</dt>
      <dd className="font-mono">{value == null ? EMPTY : value ? "Yes" : "No"}</dd>
    </div>
  );
}

const temperature = (value: number | null): string => value == null ? EMPTY : `${value}°C`;

const profileName = (id: string | null): string | null => {
  if (!id) return null;
  const tail = id.split(":").at(-1);
  return tail && /^\d+$/.test(tail) ? `${tail} g profile` : id;
};

type Detail = NonNullable<ReturnType<typeof useRoastDetail>["data"]>;

function comparisonRows(roast: Detail): Array<{ label: string; plan: string; actual: string; delta: string }> {
  const plan = summaryPlan(roast);
  const fc = roast.timing.firstCrackSeconds;
  const drop = roast.timing.dropSeconds;
  const planDrop = plan ? sumMidpoint(plan.firstCrackProjected, plan.development) : null;

  return [
    timingRow("Dry end", plan?.drying.display ?? EMPTY, roast.dryEndSeconds, midpoint(plan?.drying)),
    timingRow("First crack", plan?.firstCrackProjected.display ?? EMPTY, fc, midpoint(plan?.firstCrackProjected)),
    timingRow("Drop", planDrop == null ? EMPTY : formatClock(planDrop), drop, planDrop),
    timingRow("Development", plan?.development.display ?? EMPTY, roast.metrics.developmentSeconds, midpoint(plan?.development)),
    numberRow("FC→Drop BT", plan?.deltaBtC.display ?? EMPTY, roast.metrics.deltaBtC, numericMidpoint(plan?.deltaBtC)),
  ];
}

type SummaryRange = { low: string; high: string; display: string };
type SummaryPlan = {
  cupGoal: string;
  drying: SummaryRange;
  firstCrackProjected: SummaryRange;
  development: SummaryRange;
  deltaBtC: SummaryRange;
};

function summaryPlan(roast: Detail): SummaryPlan | null {
  if (roast.plan) return roast.plan;
  const saved = roast.savedPlan?.display;
  if (!saved) return null;
  return {
    cupGoal: saved.cupGoal,
    drying: displayRange(saved.drying),
    firstCrackProjected: sumClockRanges(saved.drying, saved.maillard),
    development: displayRange(saved.development),
    deltaBtC: displayRange(saved.deltaBtC),
  };
}

const displayRange = (range: { low: string; high: string }): SummaryRange => ({
  ...range,
  display: range.low === range.high ? range.low : `${range.low}–${range.high}`,
});

function sumClockRanges(
  left: { low: string; high: string },
  right: { low: string; high: string },
): SummaryRange {
  const low = (parseClock(left.low) ?? 0) + (parseClock(right.low) ?? 0);
  const high = (parseClock(left.high) ?? 0) + (parseClock(right.high) ?? 0);
  return displayRange({ low: formatClock(low), high: formatClock(high) });
}

function timingRow(label: string, plan: string, actual: number | null, target: number | null) {
  return {
    label,
    plan,
    actual: actual == null ? EMPTY : formatClock(actual),
    delta: actual == null || target == null ? EMPTY : `${formatSigned(actual - target)} s`,
  };
}

function numberRow(label: string, plan: string, actual: number | null, target: number | null) {
  return {
    label,
    plan,
    actual: actual == null ? EMPTY : `${formatSigned(actual)}°C`,
    delta: actual == null || target == null ? EMPTY : `${formatSigned(Number((actual - target).toFixed(1)))}°C`,
  };
}

function midpoint(range: { low: string; high: string } | undefined): number | null {
  if (!range) return null;
  const low = parseClock(range.low);
  const high = parseClock(range.high);
  return low == null || high == null ? null : (low + high) / 2;
}

function numericMidpoint(range: { low: string; high: string } | undefined): number | null {
  if (!range) return null;
  const low = Number(range.low);
  const high = Number(range.high);
  return Number.isFinite(low) && Number.isFinite(high) ? (low + high) / 2 : null;
}

function sumMidpoint(a: { low: string; high: string }, b: { low: string; high: string }): number | null {
  const left = midpoint(a);
  const right = midpoint(b);
  return left == null || right == null ? null : left + right;
}
