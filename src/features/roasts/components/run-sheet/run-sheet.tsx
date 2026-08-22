import { Modal } from "../../../../shared/ui/modal";
import type { RunSheet } from "../../lib/run-sheet";

/**
 * The run sheet, as a modal over whatever opened it.
 *
 * It is a DOCUMENT rather than a form — nothing here is editable, and the only
 * actions are print and close. That is deliberate: it is meant to be read at
 * the machine with one hand on the drum, or printed and taped to it.
 *
 * The four-column grid collapses to a stack below `lg`, where the design draws
 * it as a full-page mobile screen. The control settings stay in their own row
 * rather than wrapping into the action text, because those three numbers are
 * the thing you actually reach for.
 */
export function RunSheetView({
  sheet,
  onDismiss,
}: {
  sheet: RunSheet;
  onDismiss: () => void;
}) {
  return (
    <Modal onDismiss={onDismiss} labelledBy="run-sheet-title" width="max-w-[940px]">
      <div className="grid grid-cols-[1fr_auto] items-start gap-5 rule-b-heavy px-6 pt-6 pb-5 sm:px-8">
        <div className="flex flex-col gap-2">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-brass">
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
              nothing but lot defaults look as authoritative as a planned one. */}
          <span className="font-mono text-11 text-muted">
            {sheet.subtitle}
            {" · "}
            <span className={sheet.derivationToneClass}>{sheet.derivation}</span>
          </span>
          {/* The instruction the whole document exists to deliver. Under the
              title rather than ranged right opposite it, where it competed
              with the heading and wrapped into a ragged block. */}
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

      <div className="hidden grid-cols-[104px_104px_1fr_168px_176px] gap-4 rule-b-ink px-6 pt-3 pb-2.5 sm:px-8 lg:grid">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Stage
        </span>
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Time
        </span>
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Action
        </span>
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Condition
        </span>
        {/* The three control labels live here and only here. Repeating them on
            every row turned a 17-row table into 51 redundant words. */}
        <span className="grid grid-cols-3 gap-4">
          {(["Heat", "Air", "Drum"] as const).map((label) => (
            <span
              key={label}
              className="text-center text-9 font-semibold tracking-caps-md uppercase text-muted"
            >
              {label}
            </span>
          ))}
        </span>
      </div>

      <ol className="flex flex-col">
        {sheet.rows.map((row, index) => (
          <li
            key={`${row.stage}-${index}`}
            className="grid grid-cols-1 items-start gap-2 rule-b px-6 py-3 sm:px-8 lg:grid-cols-[104px_104px_1fr_168px_176px] lg:gap-4"
          >
            <span className="text-15 font-semibold tracking-slight">
              {row.stage}
            </span>
            <span className="font-mono text-13 text-muted">{row.eta}</span>
            <span className="text-13 leading-snug text-slate text-pretty">
              {row.action}
            </span>
            <span className="font-mono text-14 leading-snug font-semibold">
              {row.condition}
            </span>
            <span className="grid grid-cols-3 gap-4">
              {(
                [
                  ["Heat", row.heat],
                  ["Air", row.air],
                  ["Drum", row.drum],
                ] as const
              ).map(([label, value]) => (
                // Centred, not right-aligned: the three labels are 4, 3 and 4
                // characters, so ranging them right made the gap between AIR
                // and DRUM visibly tighter than the one before it.
                <span
                  key={label}
                  className="flex flex-col items-start gap-0.5 lg:items-center"
                >
                  {/* Below `lg` the table is a stack with no header, so the
                      label has to travel with the number. */}
                  <span className="text-7 font-semibold tracking-label-lg uppercase text-muted lg:hidden">
                    {label}
                  </span>
                  <span className="font-mono text-15 font-semibold">{value}</span>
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
          className="cursor-pointer bg-ink px-5.5 py-3.5 text-11 font-semibold tracking-label-md uppercase text-paper"
        >
          Print
        </button>
      </div>
    </Modal>
  );
}
