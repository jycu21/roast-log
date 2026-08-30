import { useState } from "react";
import { ChevronRight, Flame, Plus } from "lucide-react";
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
  "grid grid-cols-[40px_1fr_auto] gap-3.5 sm:grid-cols-[40px_1fr_120px_170px_104px_18px]";

/** Manual, hybrid and profile-driven machines are different kinds of thing. */
const traitTone = (machine: Machine): BadgeTone =>
  machine.firstRoastHeuristicId ? "sage" : "neutral";

export function RoasterTable() {
  const { roasters, loading, error, add, save, remove } = useRoasters();
  /** `undefined` is closed; `null` is the add sheet; a machine is the edit one. */
  const [sheet, setSheet] = useState<Machine | null | undefined>(undefined);

  if (loading && roasters.length === 0) return <RoutePending />;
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
        <QuickEntryButton />
      </PageHeader>

      <p className="mb-10 max-w-[620px] text-18 leading-[1.45] tracking-snug">
        Machines are context, not the starting point. Configure what exists.
      </p>

      <Section
        eyebrow="Configured equipment"
        action={
          <span className="font-mono text-11 text-muted">
            {roasters.length} {roasters.length === 1 ? "machine" : "machines"}
          </span>
        }
      >
        <div
          className={`${GRID} hidden rule-b-ink pb-2.5 font-mono text-10 tracking-mono uppercase text-muted sm:grid`}
        >
          <span />
          <span>Machine</span>
          <span>Roasts</span>
          <span>Channels</span>
          <span>Status</span>
          <span />
        </div>

        {roasters.length === 0 ? (
          <EmptyState>No machines are configured.</EmptyState>
        ) : null}

        {roasters.map((roaster) => (
          <button
            key={roaster.id}
            type="button"
            onClick={() => setSheet(roaster)}
            aria-label={`Edit ${roaster.name}`}
            className={`${GRID} w-full cursor-pointer items-center rule-b-hair bg-transparent py-4 text-left hover:bg-hover`}
          >
            <span className="grid h-8.5 w-8.5 place-items-center bg-surface text-brown">
              <Flame size={18} aria-hidden />
            </span>

            <span className="min-w-0">
              <b className="block text-14 font-bold">{roaster.name}</b>
              <small className="mt-1 block text-11 text-muted">
                {roaster.legacyTypeText ||
                  [roaster.manufacturer, roaster.model]
                    .filter(Boolean)
                    .join(" ") ||
                  "—"}
              </small>
            </span>

            <span className="hidden font-mono text-13 sm:block">
              {formatBatch(roaster.roastCount)}
            </span>

            {/* Counted from the machine's own configuration. A machine with no
                configured channels says so rather than borrowing another
                machine's. */}
            <span className="hidden font-mono text-10 text-muted sm:block">
              {roaster.controlChannels.length} controls ·{" "}
              {roaster.sensors.length} sensors
            </span>

            <span className="flex sm:justify-start">
              <Badge tone={roaster.active ? traitTone(roaster) : "neutral"}>
                {roaster.active ? "Active" : "Retired"}
              </Badge>
            </span>

            <ChevronRight
              size={16}
              aria-hidden
              className="hidden text-muted sm:block"
            />
          </button>
        ))}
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
