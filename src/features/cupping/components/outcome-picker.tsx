import {
  OUTCOMES,
  OUTCOME_LABEL,
  VERSUS_PREVIOUS,
  VERSUS_PREVIOUS_LABEL,
} from "../../../entities/roast/outcome";
import {
  outcomeHint,
  toggleOutcome,
  type OutcomeSelection,
} from "../lib/outcome-selection";

/**
 * The structured outcome picker.
 *
 * Two selections from one alphabetical list of eleven: a primary (required to
 * save) and an optional secondary. Rather than two separate controls, the
 * design uses one chip row where the chips carry a "1" or "2" mark — which is
 * why the toggle below is a small state machine rather than a pair of setters.
 *
 * Clicking the current primary PROMOTES the secondary into its place instead
 * of clearing both; that is what the design does and it is the behaviour that
 * makes correcting a mis-tap cheap.
 */

export function OutcomePicker({
  selection,
  onChange,
  previousBatch,
}: {
  selection: OutcomeSelection;
  onChange: (next: OutcomeSelection) => void;
  /**
   * Batch number of the previous roast of this lot, when its suggestion was
   * accepted. Null hides the comparison entirely — asking it without an
   * accepted suggestion is asking the user to compare against no change.
   */
  previousBatch: string | null;
}) {
  const hint = outcomeHint(selection);

  return (
    <section className="flex flex-col gap-4 px-6 py-6 rule-b sm:px-8">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-9 font-semibold tracking-caps-lg uppercase text-muted">
          Outcome
        </h3>
        <span className={`font-mono text-11 ${hint.toneClass}`}>
          {hint.text}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {OUTCOMES.map((outcome) => {
          const isPrimary = selection.primary === outcome;
          const isSecondary = selection.secondary === outcome;
          const selected = isPrimary || isSecondary;
          return (
            <button
              key={outcome}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(toggleOutcome(selection, outcome))}
              className={[
                "flex items-center gap-2 border px-3 py-2 text-12 transition-colors",
                isPrimary ? "bg-signal" : "bg-transparent",
                selected ? "border-ink text-ink" : "border-soft text-slate",
              ].join(" ")}
            >
              {OUTCOME_LABEL[outcome]}
              {selected ? (
                <span
                  className={`font-mono text-9 ${
                    isPrimary ? "text-signal-ink" : "text-muted"
                  }`}
                >
                  {isPrimary ? "1" : "2"}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {previousBatch ? (
        <div className="flex flex-col gap-2 pt-2">
          <div className="flex items-baseline justify-between gap-4">
            <h4 className="text-9 font-semibold tracking-caps-lg uppercase text-muted">
              vs previous roast
            </h4>
            <span className="font-mono text-11 text-muted">
              batch {previousBatch} took its suggestion
            </span>
          </div>
          <div className="flex gap-2">
            {VERSUS_PREVIOUS.map((value) => {
              const active = selection.versusPrevious === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({
                      ...selection,
                      versusPrevious: active ? null : value,
                    })
                  }
                  className={[
                    "border border-ink px-4 py-2 text-12",
                    active ? "bg-ink text-paper" : "bg-transparent text-ink",
                  ].join(" ")}
                >
                  {VERSUS_PREVIOUS_LABEL[value]}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
