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
    <Modal onDismiss={onDismiss} labelledBy="run-sheet-title" width="max-w-[820px]">
      {/* Not ModalHeader: the design's run sheet has no dismiss up here, only
          the Close in the footer, and its header is a two-column block with the
          cue set against the title. Two buttons both called "Close" would also
          be two identical targets for a screen reader. */}
      <div className="grid grid-cols-1 items-end gap-5 rule-b-heavy px-6 pt-6 pb-5 sm:px-8 lg:grid-cols-[1fr_auto]">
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
          <span className="font-mono text-11 text-muted">{sheet.subtitle}</span>
        </div>
        <span className="flex flex-col gap-1.5 lg:max-w-80 lg:items-end lg:text-right">
          <span
            className={`font-mono text-11 leading-relaxed ${sheet.derivationToneClass}`}
          >
            {sheet.derivation}
          </span>
          {/* The instruction the whole document exists to deliver. */}
          <span className="text-12 leading-snug text-pretty">{sheet.cue}</span>
        </span>
      </div>

      <div className="hidden grid-cols-[132px_1fr_178px_156px] gap-4 rule-b-ink px-6 pt-3 pb-2.5 sm:px-8 lg:grid">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Stage
        </span>
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Action
        </span>
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Condition <span className="text-faint">· ETA</span>
        </span>
        <span className="text-right text-9 font-semibold tracking-caps-md uppercase text-muted">
          Heat · Air · Drum
        </span>
      </div>

      <ol className="flex flex-col">
        {sheet.rows.map((row, index) => (
          <li
            key={`${row.stage}-${index}`}
            className="grid grid-cols-1 items-start gap-2 rule-b px-6 py-3 sm:px-8 lg:grid-cols-[132px_1fr_178px_156px] lg:gap-4"
          >
            <span className="text-15 font-semibold tracking-slight">
              {row.stage}
            </span>
            <span className="text-13 leading-snug text-slate text-pretty">
              {row.action}
            </span>
            <span className="flex flex-col gap-1">
              <span className="font-mono text-14 leading-snug font-semibold">
                {row.condition}
              </span>
              <span className="font-mono text-11 text-dim">{row.eta}</span>
            </span>
            <span className="grid grid-cols-3 gap-2">
              {(
                [
                  ["Heat", row.heat],
                  ["Air", row.air],
                  ["Drum", row.drum],
                ] as const
              ).map(([label, value]) => (
                <span key={label} className="flex flex-col gap-0.5 lg:items-end">
                  <span className="text-7 font-semibold tracking-label-lg uppercase text-muted">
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

      <div className="flex flex-wrap items-center gap-2.5 rule-t-heavy px-6 py-4.5 sm:px-8">
        <span className="mr-auto font-mono text-11 text-muted">
          Heat, air and drum are fixed for the M10
        </span>
        <button
          type="button"
          onClick={() => window.print()}
          className="cursor-pointer rule-ink bg-transparent px-5.5 py-3.5 text-11 font-semibold tracking-label-md uppercase"
        >
          Print
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="cursor-pointer bg-ink px-5.5 py-3.5 text-11 font-semibold tracking-label-md uppercase text-paper"
        >
          Close
        </button>
      </div>
    </Modal>
  );
}
