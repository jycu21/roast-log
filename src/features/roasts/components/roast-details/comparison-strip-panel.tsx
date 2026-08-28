import {
  EXECUTION_TIP,
  type RoastExecutionValue,
} from "../../../../entities/roast/execution";
import { Tip } from "../../../../shared/ui/tip";
import {
  stripToneClass,
  type ComparisonStrip,
} from "../../lib/comparison-strip";

/**
 * The comparison strip — planned versus actual.
 *
 * Sits under the derived ledger (Weight loss | Total time | Dev time | DTR),
 * separated by a 2px rule, because it is a different KIND of number: the ledger
 * says what happened, the strip says whether that was what you meant.
 *
 * The execution toggle rides on the same header row. It is a manual OK /
 * Stalled call and deliberately not derived from the drying miss the strip
 * shows two lines below — a roast can leave its window for reasons that are
 * nothing to do with the machine, and conflating the two would make the
 * advisor's mechanical variant fire on ordinary bad roasts.
 */
export function ComparisonStripPanel({
  strip,
  execution,
  onExecution,
  onRunSheet,
}: {
  strip: ComparisonStrip;
  execution: RoastExecutionValue | null;
  onExecution: (value: RoastExecutionValue) => void;
  onRunSheet: () => void;
}) {
  return (
    <div className="flex flex-col rule-t-heavy">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-4 pb-2 sm:px-8">
        <span className="flex items-center gap-2">
          <span className="text-9 font-semibold tracking-label-lg uppercase text-faint">
            Roast
          </span>
          {(["CLEAN", "STALLED"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={execution === value}
              onClick={() => onExecution(value)}
              className={`cursor-pointer rule-ink px-2.5 py-1 text-9 font-semibold tracking-label-md uppercase ${
                execution === value ? "bg-ink text-paper" : "bg-transparent"
              }`}
            >
              {value === "CLEAN" ? "OK" : "Stalled"}
            </button>
          ))}
          <Tip text={EXECUTION_TIP} label="About roast execution" />
          <button
            type="button"
            onClick={onRunSheet}
            className="cursor-pointer border border-brass bg-transparent px-2.5 py-1 text-9 font-semibold tracking-label-md uppercase text-brass"
          >
            Run sheet
          </button>
        </span>
        <span className="font-mono text-11 text-muted">{strip.hint}</span>
      </div>

      <div className="grid grid-cols-2 rule-b-ink sm:grid-cols-4">
        {strip.cells.map((cell) => (
          <span
            key={cell.label}
            className="flex flex-col gap-1.25 rule-r px-6 pt-2 pb-4.5 sm:px-8"
          >
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              {cell.label}
            </span>
            <span
              className={`font-mono text-22 font-semibold ${stripToneClass(cell.tone)}`}
            >
              {cell.value}
            </span>
            <span
              className={`text-10 font-semibold tracking-label uppercase ${stripToneClass(cell.subTone)}`}
            >
              {cell.sub}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
