import type { ExpectedPhase } from "../../lib/run-sheet";

/**
 * Shared pieces of both run sheets — the document and the active surface.
 *
 * They live here rather than in either one because the two must not drift: a
 * sheet that says "starting guess" while you plan and stays silent while you
 * roast is worse than one that never said it.
 */

/**
 * ONE banner, not seventeen stamps.
 *
 * Every derived cue on an uncalibrated profile inherits `STARTING_GUESS`, so
 * labelling each row individually put the same four words on the screen
 * seventeen times and turned a real caveat into wallpaper. Per-row sources stay
 * available inside the full-sequence disclosure for anyone who wants them.
 */
export function StartingGuessBanner({
  baselines,
}: {
  baselines: readonly string[];
}) {
  if (baselines.length === 0) return null;
  return (
    <p
      className="rule-b-ink bg-surface px-6 py-3 text-12 sm:px-8"
      data-testid="starting-guess-banner"
    >
      <span className="font-semibold">Starting guess</span>
      <span className="text-muted">
        {" "}
        · this batch profile has not been validated yet. Cues below rest on{" "}
        {baselines.join(" and ")}, which nobody has measured.
      </span>
    </p>
  );
}

/**
 * The plan's own target windows.
 *
 * SEPARATE FROM THE STEP TABLE ON PURPOSE. These are the four things the plan
 * actually committed to; the steps below fire on cues. Blending them produced a
 * per-step timetable that the machine never followed and the plan never
 * claimed.
 */
export function ExpectedPhases({
  phases,
  open = false,
}: {
  phases: readonly ExpectedPhase[];
  open?: boolean;
}) {
  if (phases.length === 0) return null;
  return (
    <details open={open} className="rule-b-ink px-6 py-3 sm:px-8">
      <summary className="cursor-pointer text-9 font-semibold tracking-caps-md uppercase text-muted">
        Expected phases
      </summary>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 pt-3 @[440px]:grid-cols-3 sm:grid-cols-6">
        {phases.map((phase) => (
          <div key={phase.label} className="flex flex-col gap-0.5">
            <dt className="text-8 font-semibold tracking-caps uppercase text-muted">
              {phase.label}
            </dt>
            <dd className="font-mono text-14">{phase.window}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
