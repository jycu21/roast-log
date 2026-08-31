import { useState } from "react";
import { ChevronRight, Flame, Plus } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useRoasters } from "../hooks/use-roasters";
import { RoasterSheet } from "./roaster-sheet";
import { PageHeader } from "../../../shared/ui/page-header";
import { Section } from "../../../shared/ui/section";
import { Badge, type BadgeTone } from "../../../shared/ui/badge";
import { QuickEntryButton } from "../../../shared/nav/quick-entry-button";
import { EmptyState, RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { formatBatch } from "../../../shared/lib/format";
import type { Machine } from "../../../shared/api/contracts";

/**
 * The machine catalogue, and the four things you can do to it: add, rename,
 * retire, delete.
 *
 * Machines are CONTEXT, not the starting point — you choose a coffee first and
 * a machine second — which is why this is the last section and reads as a
 * configuration surface rather than a dashboard.
 *
 * What is editable here is which machines you have. How a machine BEHAVES —
 * capacity, control channels, sensors, heuristics — stays authored, and the row
 * reports it rather than offering to change it. Control channels are counted
 * from the machine's own configuration and never assumed: nothing here knows
 * what "Heat / Air / Drum" is.
 *
 * The whole row is the edit affordance rather than a button in a sixth column:
 * on a phone that column costs more than the facts already fighting for the
 * width, and a row that opens what it describes needs no label.
 */

const GRID =
  "grid grid-cols-[40px_1fr_auto_18px] gap-3.5 sm:grid-cols-[40px_1fr_auto_170px_18px]";

const capacity = (minimum: number, maximum: number): string => {
  const grams = (value: number) =>
    value >= 1000 && value % 1000 === 0 ? `${value / 1000} kg` : `${value} g`;
  return minimum === maximum ? grams(maximum) : `${grams(minimum)}–${grams(maximum)}`;
};

/** Manual, hybrid and profile-driven machines are different kinds of thing. */
const traitTone = (machine: Machine): BadgeTone =>
  machine.firstRoastHeuristicId ? "sage" : "neutral";

export function RoasterTable() {
  const { roasters, loading, error, add, save, remove } = useRoasters();
  /** `undefined` is closed; `null` is the add sheet; a machine is the edit one. */
  const [sheet, setSheet] = useState<Machine | null | undefined>(undefined);

  if (error) return <AppErrorBoundary error={error} />;

  return (
    <div>
      <PageHeader eyebrow="Machines · status" title="Roasters">
        <button
          type="button"
          onClick={() => setSheet(null)}
          className="flex cursor-pointer items-center gap-2 rule-ink bg-transparent px-4 py-3 text-12 font-bold hover:border-brown hover:text-brown-dark"
        >
          <Plus size={15} aria-hidden />
          Add roaster
        </button>
        <QuickEntryButton className="hidden min-[761px]:flex" />
      </PageHeader>

      <p className="mb-10 max-w-[700px] text-18 leading-[1.45] tracking-snug">
        Machines are not interchangeable. Configure what exists, then plan
        within those boundaries.
      </p>

      <Section
        eyebrow="Configured equipment"
        action={
          <span className="font-mono text-11 text-muted">
            {loading && roasters.length === 0
              ? "…"
              : `${roasters.length} ${roasters.length === 1 ? "machine" : "machines"}`}
          </span>
        }
      >
        <div
          className={`${GRID} hidden rule-b-ink pb-2.5 font-mono text-10 tracking-mono uppercase text-muted sm:grid`}
        >
          <span />
          <span>Machine</span>
          <span>Execution / status</span>
          <span>Configuration</span>
          <span />
        </div>

        {loading && roasters.length === 0 ? <RoutePending /> : null}

        {!loading && roasters.length === 0 ? (
          <EmptyState>No machines are configured.</EmptyState>
        ) : null}

        {roasters.map((roaster) => (
          <div key={roaster.id} className="relative rule-b-hair">
            <Link
              to="/roasters/$roasterId"
              params={{ roasterId: roaster.id }}
              className={`${GRID} w-full items-center py-4 pr-14 text-left hover:bg-hover`}
            >
              <span className="grid h-8.5 w-8.5 place-items-center bg-surface-soft text-brown">
                <Flame size={18} aria-hidden />
              </span>

              <span className="min-w-0">
                <b className="block text-14 font-bold">{roaster.name}</b>
                <small className="mt-1 block text-11 text-muted">
                  {[roaster.manufacturer, roaster.model]
                    .filter(Boolean)
                    .join(" · ") || roaster.legacyTypeText || "—"}
                  {roaster.nominalCapacityMaxG > 0
                    ? ` · ${capacity(roaster.nominalCapacityMinG, roaster.nominalCapacityMaxG)}`
                    : ""}
                </small>
              </span>

              <span className="flex flex-col items-start gap-1">
                {roaster.legacyTypeText ? (
                  <Badge tone={traitTone(roaster)}>{roaster.legacyTypeText}</Badge>
                ) : null}
                <Badge tone={roaster.active ? "sage" : "neutral"}>
                  {roaster.active ? "Active" : "Retired"}
                </Badge>
              </span>

              <span className="hidden font-mono text-10 text-muted sm:block">
                {roaster.controlChannels.length} controls ·{" "}
                {roaster.sensors.length} sensors · {formatBatch(roaster.roastCount)} roasts
              </span>

              <ChevronRight size={16} aria-hidden className="text-muted" />
            </Link>
            <button
              type="button"
              onClick={() => setSheet(roaster)}
              aria-label={`Edit ${roaster.name}`}
              className="absolute top-1/2 right-8 hidden -translate-y-1/2 cursor-pointer rule-hair bg-paper px-2 py-1.5 text-9 font-bold uppercase text-muted hover:border-ink hover:text-ink sm:block"
            >
              Edit
            </button>
          </div>
        ))}
      </Section>

      <Section eyebrow="Unknown machine" title="Log without false precision">
        <p className="max-w-[760px] border-l-[3px] border-l-brown bg-surface-soft px-4 py-3 text-11">
          <b>Custom or unconfigured machine.</b> Manual roast logging remains
          available while capabilities are being defined. Planning support is
          shown only when the machine has an authored batch profile and rule.
        </p>
      </Section>

      {sheet !== undefined ? (
        <RoasterSheet
          // Keyed so opening a second machine's sheet starts from that
          // machine's values rather than the last one's.
          key={sheet?.id ?? "new"}
          {...(sheet ? { roaster: sheet } : {})}
          onDismiss={() => setSheet(undefined)}
          onSave={(input) =>
            sheet
              ? save(sheet.id, {
                  name: input.name,
                  typeText: input.typeText,
                  active: input.active,
                })
              : add({ name: input.name, typeText: input.typeText })
          }
          {...(sheet ? { onDelete: () => remove(sheet.id) } : {})}
        />
      ) : null}
    </div>
  );
}
