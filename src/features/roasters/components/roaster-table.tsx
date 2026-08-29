import { useState } from "react";
import { useRoasters } from "../hooks/use-roasters";
import { RoasterSheet } from "./roaster-sheet";
import { PageHeader } from "../../../shared/ui/page-header";
import { EmptyState, RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { formatBatch } from "../../../shared/lib/format";
import type { Machine } from "../../../shared/api/contracts";

/**
 * The machine catalogue, and the four things you can do to it: add, rename,
 * retire, delete.
 *
 * It used to be read-only on the grounds that planning and logging already own
 * this authority. They own how a machine BEHAVES — its capacity, channels,
 * sensors and heuristics are authored, and none of that is editable here. What
 * they never owned is which machines you have. Buying a second sample roaster
 * is not a code change.
 *
 * The whole row is the edit affordance rather than a button in a fifth column:
 * on a 390px phone that column costs more than the four facts already fighting
 * for the width, and a row that opens what it describes needs no label.
 */

const GRID =
  "grid grid-cols-[1fr_auto] gap-4 sm:grid-cols-[1fr_260px_90px_120px_56px] sm:gap-4";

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
          className="flex cursor-pointer items-center gap-3 bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brass"
        >
          {/* Zero line box on the glyph, so the 19px `+` widens the button
              without making it taller than every other primary action. */}
          <span className="block text-19 leading-[0] font-normal tracking-normal">
            <span className="block -translate-y-[0.1em]">+</span>
          </span>
          <span className="-mr-[0.12em] block">Add roaster</span>
        </button>
      </PageHeader>

      <div
        className={`${GRID} hidden rule-b-ink px-10 py-2.5 text-9 font-semibold tracking-caps-md uppercase text-muted sm:grid`}
      >
        <span>Name</span>
        <span>Type</span>
        <span className="text-right">Roasts</span>
        <span className="text-right">Status</span>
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
          className={`${GRID} w-full cursor-pointer items-center rule-b-hair bg-transparent px-6 py-3.5 text-left hover:bg-signal sm:px-10`}
        >
          <span className="text-17 font-semibold">{roaster.name}</span>

          <span className="text-13">
            {roaster.legacyTypeText || roaster.model || "—"}
          </span>

          <span className="font-mono text-14 sm:text-right">
            {formatBatch(roaster.roastCount)}
          </span>

          <span className="flex sm:justify-end">
            {/* One width for both words. Right-aligned chips of different
                lengths leave a ragged left edge down the column, and the
                indent puts the letter-spacing's trailing gap back on the
                left so the label sits centred in the box rather than 0.06em
                shy of it. */}
            <span
              className={`w-[104px] rule-ink py-2 text-center text-10 font-semibold tracking-label-md indent-[0.06em] uppercase ${
                roaster.active ? "bg-ink text-paper" : "bg-transparent text-muted"
              }`}
            >
              {roaster.active ? "Active" : "Retired"}
            </span>
          </span>

          <span className="hidden text-right text-11 text-dim sm:block">Edit</span>
        </button>
      ))}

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
