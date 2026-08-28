import { useEffect, useState } from "react";
import { formatClock } from "../../../../entities/measurement";
import type { ResolvedStep } from "../../../../entities/roast/resolve-plan";
import type {
  AbortReason,
  RoastEvent,
  RoastMilestone,
} from "../../../../shared/api/contracts";
import {
  advanceGuideForMilestone,
  elapsedSeconds,
  eventFor,
  initialGuideIndex,
  milestoneAvailable,
  moveGuide,
  runSheetMode,
} from "../../lib/active-roast";
import type { RunSheet } from "../../lib/run-sheet";
import { ExpectedPhases, StartingGuessBanner } from "./run-sheet-parts";

/**
 * The run sheet while the roast is happening.
 *
 * Read on a laptop beside the machine by someone who is standing up, listening
 * for crack, holding a drum lever and glancing over. That shapes every decision
 * here: the current step is visually dominant, nothing execution-critical needs
 * a hover to read, no control needs precise aim, and NO MODAL EVER OPENS during
 * routine roasting.
 *
 * TWO KINDS OF STATE, AND THEY MUST NOT MERGE.
 *
 *   guideIndex   WHERE THE OPERATOR HAS SCROLLED THE INSTRUCTIONS TO.
 *                Component state. Not persisted, not sent anywhere, not part of
 *                any roast record, and gone on refresh. Pressing "Next step" is
 *                navigation and is never, at any later point, evidence that a
 *                physical transition occurred.
 *
 *   events       WHAT SOMEONE ACTUALLY SAW. Persisted the moment it is marked,
 *                and the only thing on this screen that means anything about
 *                the coffee.
 *
 * The clock derives from the persisted CHARGE event rather than from a timer
 * started here, so leaving the sheet and coming back does not restart it.
 */

const MILESTONE_LABEL: Record<RoastMilestone, string> = {
  CHARGE: "Charge",
  DRY_END: "Dry end",
  FIRST_ISOLATED_CRACK: "First isolated crack",
  FIRST_CRACK_START: "Sustained first crack",
  DROP: "Drop",
  ABORT: "Abort",
};

const ABORT_REASONS: { value: AbortReason; label: string }[] = [
  { value: "MACHINE_PROBLEM", label: "Machine problem" },
  { value: "WRONG_COFFEE", label: "Wrong coffee" },
  { value: "EXECUTION_ISSUE", label: "Execution issue" },
  { value: "OPERATOR_CHOICE", label: "My choice" },
  { value: "OTHER", label: "Other" },
];

/** Ticks once a second while the roast is running, and not otherwise. */
const useNow = (running: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  return now;
};

export function ActiveRunSheet({
  sheet,
  sequence,
  events,
  startedInUi,
  onRecord,
  onExit,
  onFinish,
  recording,
  error,
}: {
  sheet: RunSheet;
  /** Triggers live here; the cursor maps milestones onto them. */
  sequence: readonly ResolvedStep[];
  events: readonly RoastEvent[];
  startedInUi: boolean;
  onRecord: (
    milestone: RoastMilestone,
    extra?: { abortReason?: AbortReason },
  ) => void;
  onExit: () => void;
  onFinish: () => void;
  /** The milestone currently in flight, if any. Blocks a second press. */
  recording: RoastMilestone | null;
  error: string | null;
}) {
  const mode = runSheetMode(events, startedInUi);
  const [guideIndex, setGuideIndex] = useState(() =>
    initialGuideIndex(sequence, events),
  );
  const [aborting, setAborting] = useState(false);

  const now = useNow(mode === "ACTIVE");
  const elapsed = elapsedSeconds(events, now);

  const mark = (milestone: RoastMilestone, extra?: { abortReason?: AbortReason }) => {
    // Forward-only, and only ever as a side effect of a real observation.
    setGuideIndex((current) =>
      advanceGuideForMilestone(sequence, milestone, current),
    );
    onRecord(milestone, extra);
    setAborting(false);
  };

  const current = sheet.rows[guideIndex] ?? null;
  const next = sheet.rows[guideIndex + 1] ?? null;
  const marks = (
    ["CHARGE", "DRY_END", "FIRST_ISOLATED_CRACK", "FIRST_CRACK_START", "DROP"] as const
  )
    .map((milestone) => ({ milestone, event: eventFor(events, milestone) }))
    .filter((entry) => entry.event !== null);

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <div className="grid grid-cols-[1fr_auto] items-start gap-5 rule-b-heavy px-6 pt-5 pb-4 sm:px-8">
        <div className="flex flex-col gap-1.5">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-brass">
            {mode === "READY"
              ? "Run sheet · ready"
              : mode === "ACTIVE"
                ? "Run sheet · roasting"
                : "Run sheet · finished"}
          </span>
          <h1 className="text-30 leading-none font-bold tracking-heading">
            {sheet.lotName}
          </h1>
          <span className="font-mono text-11 text-muted">{sheet.subtitle}</span>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="shrink-0 cursor-pointer rule-ink bg-transparent px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase"
        >
          {mode === "ACTIVE" ? "Leave sheet" : "Close"}
        </button>
      </div>

      <StartingGuessBanner anchors={sheet.unmeasuredAnchors} />

      {/* THE CLOCK. One, zeroed at charge, and absent before there is one —
          `0:00` before charge would claim a roast that has not started. */}
      <div className="flex flex-col gap-2 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Elapsed
        </span>
        <span
          className="font-mono text-56 leading-none font-semibold tracking-display"
          data-testid="elapsed"
        >
          {elapsed === null ? "—" : formatClock(elapsed)}
        </span>
        {marks.length > 0 ? (
          <span className="font-mono text-12 text-muted" data-testid="marks">
            {marks
              .map(
                ({ milestone, event }) =>
                  `${MILESTONE_LABEL[milestone].toLowerCase()} ${
                    event?.atSeconds == null ? "—" : formatClock(event.atSeconds)
                  }`,
              )
              .join(" · ")}
          </span>
        ) : null}
      </div>

      {mode === "FINISHED" ? (
        <FinishedPanel events={events} onFinish={onFinish} />
      ) : (
        <>
          {/* THE DOMINANT ROW. It is where the OPERATOR has the guide, and the
              label says so — the app has no telemetry and cannot know what the
              coffee is doing. */}
          <section className="flex flex-col gap-3 rule-b-ink px-6 py-5 sm:px-8">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Guide step {guideIndex + 1} of {sheet.rows.length}
            </span>
            {current ? (
              <>
                <span className="text-34 leading-none font-bold tracking-title">
                  {current.stage}
                </span>
                <span className="font-mono text-22 font-semibold" data-testid="cue">
                  {current.condition}
                </span>
                <div className="flex flex-wrap gap-x-10 gap-y-3 pt-1">
                  {current.cells.map((cell, index) => (
                    <span key={cell.channelId} className="flex flex-col gap-0.5">
                      <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
                        {sheet.columns[index]?.label}
                      </span>
                      <span className="font-mono text-30 leading-none font-semibold">
                        {cell.text}
                      </span>
                    </span>
                  ))}
                </div>
                <span className="max-w-160 text-13 leading-snug text-slate text-pretty">
                  {current.action}
                </span>
              </>
            ) : (
              <span className="text-15 text-muted">
                This plan has no steps to follow.
              </span>
            )}
          </section>

          {next ? (
            <div className="rule-b-hair px-6 py-3 text-12 text-muted sm:px-8">
              <span className="font-semibold tracking-label uppercase">Next</span>
              {" · "}
              {next.stage} · <span className="font-mono">{next.condition}</span>
            </div>
          ) : null}

          {/* Navigation. Creates nothing. */}
          <div className="grid grid-cols-[auto_1fr] gap-2 rule-b-ink px-6 py-4 sm:px-8">
            <button
              type="button"
              onClick={() =>
                setGuideIndex((i) => moveGuide(i, -1, sheet.rows.length))
              }
              disabled={guideIndex === 0}
              className="cursor-pointer rule-ink bg-transparent px-5 py-5 text-11 font-semibold tracking-label-md uppercase disabled:opacity-40"
            >
              ← Back
            </button>
            <button
              type="button"
              onClick={() =>
                setGuideIndex((i) => moveGuide(i, 1, sheet.rows.length))
              }
              disabled={guideIndex >= sheet.rows.length - 1}
              className="cursor-pointer bg-ink px-5 py-5 text-13 font-semibold tracking-label-md uppercase text-paper disabled:opacity-40"
            >
              Next step →
            </button>
            <span className="col-span-2 text-11 text-muted">
              Moves the guide only. It records nothing about the roast — mark the
              milestones below for that.
            </span>
          </div>

          {aborting ? (
            <AbortPanel
              onCancel={() => setAborting(false)}
              onAbort={(reason) => mark("ABORT", { abortReason: reason })}
              busy={recording === "ABORT"}
            />
          ) : (
            <section className="flex flex-col gap-3 rule-b-ink px-6 py-4 sm:px-8">
              <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
                Mark what you saw
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    "CHARGE",
                    "DRY_END",
                    "FIRST_ISOLATED_CRACK",
                    "FIRST_CRACK_START",
                    "DROP",
                  ] as const
                ).map((milestone) => {
                  const captured = eventFor(events, milestone);
                  const available = milestoneAvailable(events, milestone);
                  return (
                    <button
                      key={milestone}
                      type="button"
                      // Once a live observation exists this control is inert.
                      // A second press is a duplicate of one physical moment,
                      // not a correction — correcting is a later, deliberate
                      // act on the edit path. `recording` blocks the double tap
                      // that happens before the first response lands.
                      disabled={!available || recording !== null}
                      onClick={() => mark(milestone)}
                      className={`cursor-pointer px-5 py-6 text-left text-13 font-semibold tracking-label-md uppercase disabled:cursor-default ${
                        captured
                          ? "rule-ink bg-surface text-muted"
                          : "bg-ink text-paper disabled:opacity-40"
                      }`}
                    >
                      <span className="block">{MILESTONE_LABEL[milestone]}</span>
                      <span className="block pt-1 font-mono text-15 normal-case">
                        {captured
                          ? captured.atSeconds == null
                            ? "marked"
                            : formatClock(captured.atSeconds)
                          : recording === milestone
                            ? "saving…"
                            : "—"}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setAborting(true)}
                  disabled={recording !== null}
                  className="cursor-pointer rule-ink bg-transparent px-5 py-6 text-left text-13 font-semibold tracking-label-md uppercase text-muted disabled:opacity-40"
                >
                  Abort roast
                </button>
              </div>
              <p className="text-11 text-muted">
                Mark sustained first crack when cracking has clearly transitioned
                from isolated early pops into continuing crack activity. Dry end
                is useful but optional — leave it unmarked if you missed it.
              </p>
            </section>
          )}
        </>
      )}

      {error ? (
        <p
          role="alert"
          className="rule-b-ink px-6 py-3 font-mono text-12 text-status-resting sm:px-8"
        >
          {error}
        </p>
      ) : null}

      <ExpectedPhases phases={sheet.expectedPhases} />

      <details className="rule-b-ink px-6 py-3 sm:px-8">
        <summary className="cursor-pointer text-9 font-semibold tracking-caps-md uppercase text-muted">
          Full sequence
        </summary>
        <ol className="flex flex-col pt-2">
          {sheet.rows.map((row, index) => (
            <li
              key={row.stepId}
              className={`grid grid-cols-[1fr_auto] items-baseline gap-4 rule-b-hair py-2 ${
                index === guideIndex ? "font-semibold" : "text-muted"
              }`}
            >
              <span className="text-13">{row.stage}</span>
              <span className="font-mono text-12">
                {row.condition}
                {row.conditionSource === "STARTING_GUESS" ? (
                  <span className="pl-2 text-10 tracking-label uppercase text-faint">
                    guess
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

/**
 * The abort reason, inline.
 *
 * NOT A MODAL — it replaces the milestone block rather than covering the
 * screen. Aborting is also not routine roasting, which is why it is the one
 * control that asks a follow-up question at all.
 */
function AbortPanel({
  onAbort,
  onCancel,
  busy,
}: {
  onAbort: (reason: AbortReason) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  return (
    <section className="flex flex-col gap-3 rule-b-ink bg-surface px-6 py-4 sm:px-8">
      <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
        Abort this roast — why?
      </span>
      <div className="flex flex-wrap gap-2">
        {ABORT_REASONS.map((reason) => (
          <button
            key={reason.value}
            type="button"
            disabled={busy}
            onClick={() => onAbort(reason.value)}
            className="cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md uppercase disabled:opacity-40"
          >
            {reason.label}
          </button>
        ))}
      </div>
      <div>
        <button
          type="button"
          onClick={onCancel}
          className="cursor-pointer text-11 tracking-label uppercase text-muted underline"
        >
          Keep roasting
        </button>
      </div>
      <p className="text-11 text-muted">
        Everything already marked is kept. An aborted roast does not need a drop.
      </p>
    </section>
  );
}

/** Terminal. Drop and abort both end the session; neither is undone here. */
function FinishedPanel({
  events,
  onFinish,
}: {
  events: readonly RoastEvent[];
  onFinish: () => void;
}) {
  const abort = eventFor(events, "ABORT");
  return (
    <section className="flex flex-col items-start gap-3.5 rule-b-ink px-6 py-6 sm:px-8">
      <span className="text-22 font-bold tracking-snug text-brass">
        {abort ? "Roast aborted." : "Dropped."}
      </span>
      <p className="max-w-140 text-13 text-muted">
        {abort
          ? "The marks you made are kept. Add the weight and anything worth noting — the rest can wait."
          : "Add the roasted weight and anything worth noting. Colour, tasting and the curve photo can all wait."}
      </p>
      <button
        type="button"
        onClick={onFinish}
        className="cursor-pointer bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper"
      >
        Finish roast →
      </button>
    </section>
  );
}
