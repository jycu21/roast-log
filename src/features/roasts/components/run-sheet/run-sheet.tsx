import { Modal } from "../../../../shared/ui/modal";
import type { RunSheet } from "../../lib/run-sheet";
import { StartingGuessBanner, ExpectedPhases } from "./run-sheet-parts";

/**
 * The run sheet as a DOCUMENT — read at the machine, or printed and taped to it.
 *
 * Nothing here is editable and the only actions are print and close. The active
 * sheet is a different component: this one is what you read before and after,
 * that one is what you work from during.
 *
 * THERE IS NO TIME COLUMN. Sixteen of the M10's seventeen stages fire on cues,
 * not on a clock, and the column that used to sit here was interpolated from
 * bead temperatures and phase fractions — a schedule the plan never claimed.
 * The plan's four real windows are in `Expected phases` above the table, where
 * they read as targets rather than as a timetable.
 */
export function RunSheetView({
  sheet,
  onDismiss,
  onStart,
}: {
  sheet: RunSheet;
  onDismiss: () => void;
  /**
   * Enters the active sheet. Absent where the document is opened as a
   * reference — from the edit form, say, where a roast is already over.
   */
  onStart?: () => void;
}) {
  return (
    <Modal onDismiss={onDismiss} labelledBy="run-sheet-title" width="max-w-[940px]">
      <div className="grid grid-cols-[1fr_auto] items-start gap-5 rule-b-heavy px-6 pt-6 pb-5 sm:px-8">
        <div className="flex flex-col gap-2">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-brown">
            Run sheet
          </span>
          <h2
            id="run-sheet-title"
            className="text-34 leading-none font-bold tracking-title"
          >
            {sheet.lotName}
          </h2>
          {/* Provenance rides on the subtitle rather than in its own ranged-
              right block. Losing it entirely would make a sheet built from
              nothing but profile defaults look as authoritative as a planned
              one. */}
          <span className="font-mono text-11 text-muted">
            {sheet.subtitle}
            {" · "}
            <span className={sheet.derivationToneClass}>{sheet.derivation}</span>
          </span>
          {/* The instruction the whole document exists to deliver. */}
          <span className="max-w-140 text-12 leading-snug text-pretty">
            {sheet.cue}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 cursor-pointer rule-ink bg-transparent px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase"
        >
          Close
        </button>
      </div>

      <StartingGuessBanner baselines={sheet.unmeasuredBaselines} />
      <ExpectedPhases phases={sheet.expectedPhases} />

      <div className="hidden grid-cols-[128px_1fr_minmax(220px,auto)_minmax(176px,auto)] gap-4 rule-b-ink px-6 pt-3 pb-2.5 sm:px-8 lg:grid">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Stage
        </span>
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Action
        </span>
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Wait for
        </span>
        {/* ONE COLUMN PER CHANNEL THE MACHINE EXPOSES, in its own order.
            Not a fixed Heat/Air/Drum: a fluid bed has no drum, and a hybrid has
            two energy inputs that must both appear by name. */}
        <span
          className="grid gap-4"
          style={{ gridTemplateColumns: `repeat(${sheet.columns.length}, minmax(0, 1fr))` }}
        >
          {sheet.columns.map((column) => (
            <span
              key={column.channelId}
              className="text-center text-9 font-semibold tracking-caps-md uppercase text-muted"
            >
              {column.label}
            </span>
          ))}
        </span>
      </div>

      <ol className="flex flex-col">
        {sheet.rows.map((row) => (
          <li
            key={row.stepId}
            className="grid grid-cols-1 items-start gap-2 rule-b px-6 py-3 sm:px-8 lg:grid-cols-[128px_1fr_minmax(220px,auto)_minmax(176px,auto)] lg:gap-4"
          >
            <span className="text-15 font-semibold tracking-slight">
              {row.stage}
            </span>
            <span className="text-13 leading-snug text-slate text-pretty">
              {row.action}
            </span>
            <span className="font-mono text-14 leading-snug font-semibold">
              {row.condition}
            </span>
            <span
              className="grid gap-4"
              style={{ gridTemplateColumns: `repeat(${sheet.columns.length}, minmax(0, 1fr))` }}
            >
              {row.cells.map((cell, cellIndex) => (
                <span
                  key={cell.channelId}
                  className="flex flex-col items-start gap-0.5 lg:items-center"
                >
                  {/* Below `lg` the table is a stack with no header, so the
                      label has to travel with the number. */}
                  <span className="text-7 font-semibold tracking-label-lg uppercase text-muted lg:hidden">
                    {sheet.columns[cellIndex]?.label}
                  </span>
                  <span className="font-mono text-15 font-semibold">{cell.text}</span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>

      <section
        aria-label="While roasting"
        className="flex flex-col gap-3 rule-t-heavy bg-surface px-6 pt-5.5 pb-6 sm:px-8"
      >
        <h3 className="text-10 font-semibold tracking-caps-lg uppercase">
          While roasting
        </h3>
        <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-x-8">
          {sheet.rules.map((rule) => (
            <li
              key={rule}
              className="grid grid-cols-[10px_1fr] items-start gap-2.5"
            >
              <span className="mt-1.75 block h-1.5 w-1.5 bg-ink" />
              <span className="text-13 leading-snug text-pretty">{rule}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2.5 rule-t-heavy px-6 py-4.5 sm:px-8">
        <button
          type="button"
          onClick={() => window.print()}
          className="cursor-pointer rule-ink bg-transparent px-5.5 py-3.5 text-11 font-semibold tracking-label-md uppercase"
        >
          Print
        </button>
        {onStart ? (
          <button
            type="button"
            onClick={onStart}
            className="cursor-pointer bg-ink px-5.5 py-3.5 text-11 font-semibold tracking-label-md uppercase text-paper"
          >
            Start roast →
          </button>
        ) : null}
      </div>
    </Modal>
  );
}
