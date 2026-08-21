import { Link } from "@tanstack/react-router";
import { formatSigned } from "../../../entities/measurement";
import {
  HEAT_TOLERANCE_META,
  type HeatToleranceValue,
} from "../../../entities/green-lot/heat-tolerance";
import {
  formatReferenceStatus,
  type CuppingVerdictValue,
  type RoastExecutionValue,
} from "../../../entities/roast/execution";
import { formatDayMonth, formatPercent } from "../../../shared/lib/format";

/**
 * The attention band — two panels under the Today board.
 *
 * Distinct from the three status columns above it, and deliberately so: those
 * are "what do I do next with this roast", these are "something about the
 * FILING looks wrong". A reference roast nobody has cupped is a profile you
 * cannot trust; a lot whose drying keeps leaving its window is probably filed
 * at the wrong heat tolerance.
 *
 * Each panel shows a zero-padded count in mono at 22px, an explanatory second
 * line, and either its items or "Nothing pending." — the empty state is drawn,
 * not omitted, so the panel does not silently vanish on a good week.
 */

export interface CupReferenceItem {
  id: string;
  batch: string;
  lotName: string;
  roastDate: string;
  dtrPct?: number | null;
  execution: RoastExecutionValue;
  cuppingVerdict: CuppingVerdictValue;
}

export interface ToleranceRecheckItem {
  lotId: string;
  lotName: string;
  heatTolerance: HeatToleranceValue;
  missedCount: number;
  worstDryDeltaSeconds: number;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

export function AttentionBand({
  cupReferenceRoasts,
  recheckTolerance,
}: {
  cupReferenceRoasts: readonly CupReferenceItem[];
  recheckTolerance: readonly ToleranceRecheckItem[];
}) {
  return (
    <div className="grid grid-cols-1 rule-b-ink md:grid-cols-2">
      <Panel
        title="Cup this reference roast"
        why="reference roasts that have not been cupped yet"
        count={cupReferenceRoasts.length}
        rule
      >
        {cupReferenceRoasts.map((roast) => (
          <Link
            key={roast.id}
            to="/roasts/$roastId/cupping"
            params={{ roastId: roast.id }}
            resetScroll={false}
            className={ROW_CLASS}
          >
            <Row
              tag={roast.batch}
              title={roast.lotName}
              note={[
                formatReferenceStatus(roast.execution, roast.cuppingVerdict),
                formatDayMonth(roast.roastDate),
                `DTR ${formatPercent(roast.dtrPct ?? 0)}`,
              ].join(" · ")}
              actionLabel="Cup it"
            />
          </Link>
        ))}
      </Panel>

      <Panel
        title="Re-check heat tolerance"
        why="drying missing its expected range by more than ±30 s"
        count={recheckTolerance.length}
      >
        {recheckTolerance.map((lot) => (
          <Link
            key={lot.lotId}
            to="/green-lots/$lotId"
            params={{ lotId: lot.lotId }}
            resetScroll={false}
            className={ROW_CLASS}
          >
            <Row
              // The tag is how many roasts are off, not a batch number — this
              // panel is about a lot, not a single roast.
              tag={pad2(lot.missedCount)}
              title={lot.lotName}
              note={[
                `Set to ${HEAT_TOLERANCE_META[lot.heatTolerance].label}`,
                `${lot.missedCount} ${lot.missedCount === 1 ? "roast" : "roasts"} off`,
                `worst ${formatSigned(lot.worstDryDeltaSeconds)} s`,
              ].join(" · ")}
              actionLabel="Re-check"
            />
          </Link>
        ))}
      </Panel>
    </div>
  );
}

function Panel({
  title,
  why,
  count,
  rule = false,
  children,
}: {
  title: string;
  why: string;
  count: number;
  /** 1px divider between the two panels; the right-hand one has none. */
  rule?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`flex flex-col ${rule ? "md:rule-r-ink" : ""}`}
      aria-label={title}
    >
      <div className="grid grid-cols-[1fr_auto] items-baseline gap-3.5 px-6 pt-4.5 pb-3.5 sm:pl-10">
        <span className="flex flex-col gap-1.5">
          <span className="text-10 font-semibold tracking-caps-lg uppercase">
            {title}
          </span>
          <span className="text-11 text-muted">{why}</span>
        </span>
        <span className="font-mono text-22 font-semibold">{pad2(count)}</span>
      </div>
      {count === 0 ? (
        <div className="px-6 pb-4.5 sm:pl-10">
          <span className="text-12 text-dim">Nothing pending.</span>
        </div>
      ) : (
        children
      )}
    </section>
  );
}

/**
 * The row is presentational and each caller supplies its own typed <Link>.
 * Passing `to` down as a string would need a cast that throws away exactly the
 * route typing that makes a renamed route a compile error.
 */
const ROW_CLASS =
  "grid grid-cols-[34px_1fr_auto] items-center gap-3 rule-t px-6 py-3 hover:bg-surface sm:pl-10";

function Row({
  tag,
  title,
  note,
  actionLabel,
}: {
  tag: string;
  title: string;
  note: string;
  actionLabel: string;
}) {
  return (
    <>
      <span className="font-mono text-12 text-muted">{tag}</span>
      <span className="flex flex-col gap-0.75">
        <span className="text-14 font-semibold">{title}</span>
        <span className="text-11 text-muted">{note}</span>
      </span>
      <span className="border border-ink px-3 py-2 text-9 font-semibold tracking-label-lg uppercase whitespace-nowrap">
        {actionLabel}
      </span>
    </>
  );
}
