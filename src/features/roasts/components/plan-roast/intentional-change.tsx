import { Badge } from "../../../../shared/ui/badge";
import { Section } from "../../../../shared/ui/section";
import type { ResolvePlanResponse } from "../../../../shared/api/contracts";
import type { ExperimentDraft } from "../../lib/experiment-prefill";
import { describeAppliedChange } from "../../lib/applied-change";

/**
 * The intentional change — one deliberate departure from the roast this plan is
 * built on.
 *
 * IT APPEARS ONLY WHERE THERE IS SOMETHING TO DEPART FROM. A cold start has no
 * base roast, and a borrowed starting guess is already somebody's hypothesis;
 * putting this step in front of every roast would turn "what am I changing?"
 * into a field to be got past rather than a decision.
 *
 * TWO DIFFERENT THINGS LIVE HERE, and they must not be confused.
 *
 * The PLANNER'S OWN CHANGE (`appliedChange`) is one the record already carries:
 * it comes from a suggestion accepted after a previous roast was cupped, and
 * the resolver has already folded it into the numbers. It is reported, never
 * edited — the plan on screen is the plan with it in.
 *
 * The OPERATOR'S STATEMENT is what they are testing, saved beside the roast as
 * an experiment. It changes no plan value, calibrates nothing and teaches no
 * rule; it records that a human decided to test something, so the next person
 * reading this roast knows what question it was asking.
 *
 * Nothing here infers a change from tasting notes. The human says what it is.
 */
export function IntentionalChange({
  resolution,
  experiment,
  onExperimentChange,
  baselineOptions,
  suggestedChange,
}: {
  resolution: ResolvePlanResponse;
  /** Null is OFF, and OFF is the default. */
  experiment: ExperimentDraft | null;
  onExperimentChange: (next: ExperimentDraft | null) => void;
  /** Real roast records. A baseline is chosen, never typed. */
  baselineOptions: readonly { id: string; batch: string; roastDate: string }[];
  suggestedChange: string | null;
}) {
  const base = resolution.sameLotPlanBasis;
  const applied = resolution.appliedChange;
  const on = experiment !== null;

  return (
    <>
      <Section eyebrow="What this plan is built on">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rule-hair bg-white p-4">
            <span className="block font-mono text-10 tracking-mono uppercase text-muted">
              Base
            </span>
            <b className="mt-2 block text-18 tracking-heading">
              {base ? `Roast ${base.sourceBatch}` : "No base roast"}
            </b>
            <p className="mt-1.5 text-11 text-muted">
              Everything not named as a change stays as this roast ran it.
            </p>
          </div>

          <div className="rule-hair bg-white p-4">
            <span className="block font-mono text-10 tracking-mono uppercase text-muted">
              Change
            </span>
            {applied ? (
              <>
                <b className="mt-2 block text-18 tracking-heading">
                  {describeAppliedChange(applied)}
                </b>
                <p className="mt-1.5 text-11 text-muted">
                  Accepted after Roast {base?.sourceBatch ?? "—"} was cupped. It
                  is already in the numbers below.
                </p>
              </>
            ) : (
              <>
                <b className="mt-2 block text-18 tracking-heading text-muted">
                  None
                </b>
                <p className="mt-1.5 text-11 text-muted">
                  The plan repeats its base roast. Describe a test below if you
                  are changing something on purpose.
                </p>
              </>
            )}
          </div>
        </div>
      </Section>

      <Section eyebrow="Optional" title="Are you testing something?">
        <label className="flex w-max cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={on}
            onChange={(event) =>
              onExperimentChange(
                event.target.checked
                  ? { hypothesis: "", baselineRoastId: null, intendedChange: "" }
                  : null,
              )
            }
            className="size-3.5 accent-ink"
          />
          <span className="text-12">Record this roast as a test</span>
        </label>

        {experiment === null ? (
          <p className="mt-3.5 max-w-[56ch] text-11 text-muted">
            Off by default. A roast that is simply the next one does not need a
            hypothesis attached to it.
          </p>
        ) : (
          <div className="mt-5 flex flex-col gap-5">
            <label className="grid gap-2 font-mono text-10 tracking-mono uppercase text-muted">
              What do you expect?
              <input
                value={experiment.hypothesis}
                aria-label="Hypothesis"
                onChange={(event) =>
                  onExperimentChange({
                    ...experiment,
                    hypothesis: event.target.value,
                  })
                }
                placeholder="A gentler charge will keep more acidity"
                className="rule-hair bg-white px-3 py-3 font-sans text-13 tracking-normal normal-case text-ink outline-none focus:border-brown"
              />
            </label>

            <div className="grid gap-2">
              <span className="font-mono text-10 tracking-mono uppercase text-muted">
                Compared with
              </span>
              {baselineOptions.length === 0 ? (
                <p className="text-11 text-dim">
                  No earlier roast to test against yet. You can still describe
                  the test and pick a baseline later.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {baselineOptions.map((option) => {
                    const picked = experiment.baselineRoastId === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={picked}
                        onClick={() =>
                          onExperimentChange({
                            ...experiment,
                            baselineRoastId: option.id,
                          })
                        }
                        className={`cursor-pointer rule-ink px-3 py-2 font-mono text-11 font-bold ${
                          picked ? "bg-ink text-paper" : "bg-transparent"
                        }`}
                      >
                        Roast {option.batch}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <label className="grid gap-2 font-mono text-10 tracking-mono uppercase text-muted">
              What did you change?
              <input
                value={experiment.intendedChange}
                aria-label="Intended change"
                onChange={(event) =>
                  onExperimentChange({
                    ...experiment,
                    intendedChange: event.target.value,
                  })
                }
                placeholder="Maillard target −15 s"
                className="rule-hair bg-white px-3 py-3 font-sans text-13 tracking-normal normal-case text-ink outline-none focus:border-brown"
              />
            </label>
            {/* Filled in from two windows that are BOTH already on screen — the
                plan's Maillard target and the baseline's. The operator confirms
                or rewrites it; nothing reads it back. */}
            {suggestedChange && experiment.intendedChange !== suggestedChange ? (
              <button
                type="button"
                onClick={() =>
                  onExperimentChange({
                    ...experiment,
                    intendedChange: suggestedChange,
                  })
                }
                className="w-fit cursor-pointer text-11 text-brown-dark underline"
              >
                Use {suggestedChange}
              </button>
            ) : null}

            <p className="flex flex-wrap items-center gap-2.5">
              <Badge tone="neutral">Recorded beside the roast</Badge>
              <span className="text-11 text-muted">
                It changes nothing about the plan, and no rule for future roasts.
              </span>
            </p>
          </div>
        )}
      </Section>
    </>
  );
}
