import { Link } from "@tanstack/react-router";
import { formatSigned } from "../../../entities/measurement";
import { HEAT_TOLERANCE_META } from "../../../entities/green-lot/heat-tolerance";
import { formatReferenceStatus } from "../../../entities/roast/execution";
import { formatDayMonth, formatPercent } from "../../../shared/lib/format";
import type {
  CupReferenceItem,
  ToleranceRecheckItem,
} from "./attention-band";

/**
 * The Today board as the mobile frame draws it.
 *
 * GROUPED BY ACTION, NOT STATUS. The desktop board is three columns in
 * lifecycle order — needs details, resting, ready — because a wide screen can
 * show the whole pipeline at once and you read it left to right. A phone shows
 * one group at a time, so the design reorders them by urgency: what can you do
 * right now (Cup now), then what needs finishing (Add details), then what you
 * can only wait for (Wait). Same items, same server-decided kinds; different
 * question.
 *
 * The two attention panels follow as two more groups rather than the desktop's
 * side-by-side band, for the same reason — there is no room for two columns.
 *
 * NOTE ON THE ITEM NOTES. The design canvas hardcodes a note per status
 * ("Degassing — 4 days left"). We render the server's `WorkItem.note` instead,
 * which is what the desktop board already does and what the schema exists for:
 * the server decides what needs attention AND why. Hardcoding the string here
 * would mean the same item explained itself differently on two screens.
 */

export interface BoardItem {
  id: string;
  kind: "ADD_DETAILS" | "WAIT" | "CUP_NOW";
  roastId: string;
  batch: string;
  lotName: string;
  note: string;
}

/**
 * Urgency order, not lifecycle order. Deliberately the reverse of the desktop
 * columns' reading order — see the note above.
 */
const GROUPS = [
  { kind: "CUP_NOW", label: "Cup now", bar: "bg-status-ready" },
  { kind: "ADD_DETAILS", label: "Add details", bar: "bg-status-draft" },
  { kind: "WAIT", label: "Wait", bar: "bg-status-resting" },
] as const;

const pad2 = (n: number): string => String(n).padStart(2, "0");

export function MobileBoard({
  items,
  cupReferenceRoasts,
  recheckTolerance,
}: {
  items: readonly BoardItem[];
  cupReferenceRoasts: readonly CupReferenceItem[];
  recheckTolerance: readonly ToleranceRecheckItem[];
}) {
  return (
    // `data-layout` is the seam tests use to pick a tree. Both render — the
    // breakpoint is CSS-only — so a query that does not scope finds each item
    // twice.
    <div data-layout="board-mobile" className="flex flex-col lg:hidden">
      {GROUPS.map((group) => {
        const groupItems = items.filter((item) => item.kind === group.kind);
        return (
          <Group
            key={group.kind}
            label={group.label}
            count={groupItems.length}
          >
            {groupItems.map((item) => (
              <Link
                key={item.id}
                to="/roasts/$roastId"
                params={{ roastId: item.roastId }}
                resetScroll={false}
                className="grid grid-cols-[4px_34px_1fr] items-center gap-3 rule-t px-5 py-3"
              >
                <span className={`block h-8.5 w-1 ${group.bar}`} />
                <span className="font-mono text-12 text-muted">
                  {item.batch}
                </span>
                <span className="flex flex-col gap-0.75">
                  <span className="text-15 font-semibold tracking-slight">
                    {item.lotName}
                  </span>
                  <span className="text-11 text-muted">{item.note}</span>
                </span>
              </Link>
            ))}
          </Group>
        );
      })}

      <Group
        label="Cup this reference roast"
        count={cupReferenceRoasts.length}
      >
        {cupReferenceRoasts.map((roast) => (
          <Link
            key={roast.id}
            to="/roasts/$roastId/cupping"
            params={{ roastId: roast.id }}
            resetScroll={false}
            className="grid grid-cols-[4px_34px_1fr] items-center gap-3 rule-t px-5 py-3"
          >
            <span className="block h-8.5 w-1 bg-brass" />
            <span className="font-mono text-12 text-muted">{roast.batch}</span>
            <span className="flex flex-col gap-0.75">
              <span className="text-15 font-semibold tracking-slight">
                {roast.lotName}
              </span>
              <span className="text-11 text-muted">
                {[
                  formatReferenceStatus(roast.execution, roast.cuppingVerdict),
                  formatDayMonth(roast.roastDate),
                  `DTR ${formatPercent(roast.dtrPct ?? 0)}`,
                ].join(" · ")}
              </span>
            </span>
          </Link>
        ))}
      </Group>

      <Group label="Re-check heat tolerance" count={recheckTolerance.length}>
        {recheckTolerance.map((lot) => (
          <Link
            key={lot.lotId}
            to="/green-lots/$lotId"
            params={{ lotId: lot.lotId }}
            resetScroll={false}
            className="grid grid-cols-[4px_34px_1fr] items-center gap-3 rule-t px-5 py-3"
          >
            <span className="block h-8.5 w-1 bg-status-resting" />
            <span className="font-mono text-12 text-muted">
              {pad2(lot.missedCount)}
            </span>
            <span className="flex flex-col gap-0.75">
              <span className="text-15 font-semibold tracking-slight">
                {lot.lotName}
              </span>
              <span className="text-11 text-muted">
                {[
                  `Set to ${HEAT_TOLERANCE_META[lot.heatTolerance].label}`,
                  `${lot.missedCount} ${lot.missedCount === 1 ? "roast" : "roasts"} off`,
                  `worst ${formatSigned(lot.worstDryDeltaSeconds)} s`,
                ].join(" · ")}
              </span>
            </span>
          </Link>
        ))}
      </Group>
    </div>
  );
}

function Group({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label} className="flex flex-col rule-b-ink">
      <div className="flex items-baseline justify-between gap-3 px-5 pt-4 pb-2.5">
        <h2 className="text-11 font-semibold tracking-caps-lg uppercase">
          {label}
        </h2>
        <span className="font-mono text-26 leading-none font-semibold">
          {pad2(count)}
        </span>
      </div>
      {count === 0 ? (
        <p className="px-5 pb-4 text-12 text-dim">Nothing here.</p>
      ) : (
        children
      )}
    </section>
  );
}
