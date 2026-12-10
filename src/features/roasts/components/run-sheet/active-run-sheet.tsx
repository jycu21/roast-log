import { useEffect, useRef, useState } from "react";
import { formatClock } from "../../../../entities/measurement";
import type { ResolvedStep } from "../../../../entities/roast/resolve-plan";
import type {
  AbortReason,
  RoastEvent,
  RoastMilestone,
} from "../../../../shared/api/contracts";
import { Badge, type BadgeTone } from "../../../../shared/ui/badge";
import { Section } from "../../../../shared/ui/section";
import { EMPTY } from "../../../../shared/lib/format";
import {
  advanceGuideForMilestone,
  elapsedSeconds,
  eventFor,
  initialGuideIndex,
  milestoneAvailable,
  moveGuide,
  runSheetMode,
} from "../../lib/active-roast";
import type { PlanBasis } from "../../lib/plan-basis";
import type { RunSheet, RunSheetRow } from "../../lib/run-sheet";
import type { RunSheetColumn } from "../../lib/run-sheet-columns";
import { ExpectedPhases, StartingGuessBanner } from "./run-sheet-parts";

/**
 * The run sheet — the screen that EXECUTES an accepted plan.
 *
 * Read on a laptop or tablet beside the machine by someone standing up,
 * listening for crack, holding a drum lever and glancing over. That shapes
 * every decision here: the current controls are the largest thing on the page,
 * nothing execution-critical needs a hover, no control needs precise aim, and
 * NO MODAL EVER OPENS during routine roasting.
 *
 * IT IS NOT A TIMER. The clock is visible and deliberately not the hero — what
 * the operator needs at a glance is which settings should be live now, what
 * they are waiting for, what comes next, and where they are in the whole plan.
 * A screen that answered only "how long has it been" would be useless standing
 * at a drum.
 *
 * FOCUS AND OVERVIEW BOTH, ALWAYS. The current step is dominant and the entire
 * accepted plan stays on the page under it. An operator who looked away needs
 * to recover orientation without pressing anything, and a wizard that showed
 * only current-and-next would make that impossible.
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
 *
 * THE PLAN IS ALREADY FROZEN. Nothing here re-resolves it: the rows, the cues
 * and the columns all come from the accepted snapshot handed in as `sheet`.
 */

const MILESTONE_LABEL: Record<RoastMilestone, string> = {
  CHARGE: "Charge",
  DRY_END: "Dry end",
  FIRST_ISOLATED_CRACK: "First isolated crack",
  FIRST_CRACK_START: "Sustained first crack",
  DROP: "Drop",
  ABORT: "Abort",
};

const OBSERVABLE = [
  "CHARGE",
  "DRY_END",
  "FIRST_ISOLATED_CRACK",
  "FIRST_CRACK_START",
  "DROP",
] as const;

const ABORT_REASONS: { value: AbortReason; label: string }[] = [
  { value: "MACHINE_PROBLEM", label: "Machine problem" },
  { value: "WRONG_COFFEE", label: "Wrong coffee" },
  { value: "EXECUTION_ISSUE", label: "Execution issue" },
  { value: "OPERATOR_CHOICE", label: "My choice" },
  { value: "OTHER", label: "Other" },
];

const BASIS_TONE: Record<string, BadgeTone> = {
  REFERENCE: "sage",
  SAME_LOT: "sage",
  DEVELOPMENT: "blue",
  NEW_COFFEE: "brown",
  BORROWED_START: "brown",
  NEEDS_CHOICE: "brown",
  UNAVAILABLE: "neutral",
};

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

/** What the roast is being run on, stated once at the top and never again. */
export interface RunSheetContext {
  machineName: string | null;
  profileLabel: string | null;
  plannedGrams: number | null;
  /** From the accepted plan. Null when it named none — never invented. */
  basis: PlanBasis | null;
}

export function ActiveRunSheet({
  sheet,
  sequence,
  context,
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
  context: RunSheetContext;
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

  /**
   * REOPENING A ROAST IN PROGRESS.
   *
   * The events are fetched AFTER this mounts, so the initial cursor is computed
   * against an empty list and lands on step one — which is wrong on a roast
   * that is already charged, and this is the screen most likely to be reopened
   * mid-roast on a second device.
   *
   * The floor is re-derived whenever the marks change and only ever pulls the
   * cursor FORWARD, so it corrects the cold mount without fighting an operator
   * who has deliberately paged back to re-read an earlier step.
   */
  const floor = initialGuideIndex(sequence, events);
  const lastFloor = useRef(floor);
  useEffect(() => {
    if (floor > lastFloor.current)
      setGuideIndex((index) => Math.max(index, floor));
    lastFloor.current = floor;
  }, [floor]);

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
  const chargeTarget =
    sheet.expectedPhases.find((phase) => phase.label === "Charge")?.window ?? null;
  const marks = OBSERVABLE.map((milestone) => ({
    milestone,
    event: eventFor(events, milestone),
  }))
    .filter((entry) => entry.event !== null)
    .map(
      ({ milestone, event }) =>
        `${MILESTONE_LABEL[milestone].toLowerCase()} ${
          event?.atSeconds == null ? EMPTY : formatClock(event.atSeconds)
        }`,
    )
    .join(" · ");

  return (
    <div data-run-sheet={mode}>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4 rule-b-ink pb-6">
        <div>
          <span className="block text-10 font-bold tracking-eyebrow uppercase text-muted">
            {[sheet.lotName, sheet.subtitle].filter(Boolean).join(" · ")}
          </span>
          <h1 className="mt-3 text-32 leading-none font-bold tracking-hero sm:text-39">
            Run sheet
          </h1>
          {/* A COMPACT BASIS, not a source badge under every value. What each
              number rests on is a question for Why this plan; standing at the
              machine the answer that matters is which plan this is. */}
          {context.basis ? (
            <p
              className="mt-3.5 flex flex-wrap items-center gap-2.5"
              data-run-basis={context.basis.kind}
            >
              <Badge tone={BASIS_TONE[context.basis.kind] ?? "neutral"}>
                {context.basis.headline}
              </Badge>
              <span className="text-12 text-muted">{context.basis.detail}</span>
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onExit}
            className="cursor-pointer rule-ink bg-transparent px-4 py-3 text-12 font-bold"
          >
            {mode === "ACTIVE" ? "Leave sheet" : "Close"}
          </button>
        </div>
      </header>

      <StartingGuessBanner baselines={sheet.unmeasuredBaselines} />

      {/* THE CLOCK AND WHAT HAS BEEN MARKED. Visible in every state, including
          after the drop — the marks are the roast's record and reading them
          back should not require leaving the sheet. Deliberately not the hero:
          standing at the machine, the settings matter more than the seconds. */}
      <div className="mb-6 flex flex-wrap items-baseline gap-x-6 gap-y-2 rule-b-hair pb-4">
        <span className="font-mono text-10 tracking-mono uppercase text-muted">
          Elapsed
        </span>
        <span
          className="font-mono text-25 leading-none font-bold"
          data-testid="elapsed"
        >
          {elapsed === null ? EMPTY : formatClock(elapsed)}
        </span>
        {marks.length > 0 ? (
          <span className="font-mono text-11 text-muted" data-testid="marks">
            {marks}
          </span>
        ) : null}
      </div>

      {mode === "FINISHED" ? (
        <FinishedPanel events={events} onFinish={onFinish} />
      ) : (
        <>
          {/* STICKY ON A TABLET, which is where this screen is actually read.
              The focus region holds its place while the full plan scrolls under
              it, so glancing down at the sequence never costs the current
              settings. */}
          <div className="mb-10 bg-paper md:sticky md:top-0 md:z-20 md:pt-2">
            <FocusPanel
              mode={mode}
              current={current}
              next={next}
              columns={sheet.columns}
              guideIndex={guideIndex}
              total={sheet.rows.length}
              context={context}
              lotName={sheet.lotName}
              chargeTarget={chargeTarget}
              recording={recording}
              onCharge={() => mark("CHARGE")}
              onBack={() =>
                setGuideIndex((i) => moveGuide(i, -1, sheet.rows.length))
              }
              onNext={() =>
                setGuideIndex((i) => moveGuide(i, 1, sheet.rows.length))
              }
            />
          </div>

          {aborting ? (
            <AbortPanel
              onCancel={() => setAborting(false)}
              onAbort={(reason) => mark("ABORT", { abortReason: reason })}
              busy={recording === "ABORT"}
            />
          ) : (
            <Section
              eyebrow="Actual observations"
              title="What happened"
              action={
                <button
                  type="button"
                  onClick={() => setAborting(true)}
                  disabled={recording !== null}
                  className="cursor-pointer bg-transparent text-11 text-flag hover:underline disabled:opacity-40"
                >
                  Abort roast
                </button>
              }
            >
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
                {OBSERVABLE.map((milestone) => {
                  const captured = eventFor(events, milestone);
                  const available = milestoneAvailable(events, milestone);
                  return (
                    <button
                      key={milestone}
                      type="button"
                      data-milestone={milestone}
                      // Once a live observation exists this control is inert. A
                      // second press is a duplicate of one physical moment, not
                      // a correction — correcting is a later, deliberate act on
                      // the edit path. `recording` blocks the double tap that
                      // happens before the first response lands.
                      disabled={!available || recording !== null}
                      onClick={() => mark(milestone)}
                      className={`grid cursor-pointer gap-2 rule-hair px-3.5 py-4 text-left disabled:cursor-default ${
                        captured
                          ? "border-sage-rule bg-white text-sage"
                          : "bg-white hover:border-brown disabled:opacity-40"
                      }`}
                    >
                      <span className="text-12 font-bold">
                        {MILESTONE_LABEL[milestone]}
                      </span>
                      <span className="font-mono text-14">
                        {captured
                          ? captured.atSeconds == null
                            ? "marked"
                            : formatClock(captured.atSeconds)
                          : recording === milestone
                            ? "saving…"
                            : EMPTY}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-4 max-w-[72ch] text-11 text-muted">
                Mark sustained first crack when cracking has clearly transitioned
                from isolated early pops into continuing crack activity. Dry end
                is useful but optional — leave it unmarked if you missed it.
              </p>
            </Section>
          )}
        </>
      )}

      {error ? (
        <p role="alert" className="mb-8 font-mono text-12 text-flag">
          {error}
        </p>
      ) : null}

      {/* THE WHOLE PLAN, always. Not a disclosure and not replaced by the focus
          panel above it — an operator who was distracted recovers orientation
          by reading, not by pressing. */}
      <Section
        eyebrow="Accepted plan"
        title="Every step"
        action={
          <span className="font-mono text-11 text-muted">
            {sheet.rows.length} steps
          </span>
        }
      >
        <PlanTable
          rows={sheet.rows}
          columns={sheet.columns}
          guideIndex={mode === "FINISHED" ? -1 : guideIndex}
        />
      </Section>

      <ExpectedPhases phases={sheet.expectedPhases} />

      <p className="mt-8 max-w-[72ch] text-11 text-muted">
        No live telemetry is connected. The plan's targets are guidance; the
        marks above are the only record of what actually happened.
      </p>
    </div>
  );
}

/**
 * The focus region: what to do NOW, what to wait for, what comes NEXT.
 *
 * ONE COMPONENT FOR BOTH STATES, because pre-charge and mid-roast are the same
 * question asked at different moments — which settings should be live, and what
 * am I waiting for. The only differences are the clock (there is none before
 * charge) and the primary action.
 *
 * THE CUE BLOCK IS DELIBERATELY EXTENSIBLE. It renders a trigger today. When
 * the planner starts returning an expected time window and a trajectory
 * reading, they are two more rows in the same block — and until it does, they
 * render NOTHING. No placeholder, no empty range, no greyed-out label
 * advertising a field the record cannot fill.
 */
function FocusPanel({
  mode,
  current,
  next,
  columns,
  guideIndex,
  total,
  context,
  lotName,
  chargeTarget,
  recording,
  onCharge,
  onBack,
  onNext,
}: {
  mode: "READY" | "ACTIVE" | "DOCUMENT" | "FINISHED";
  current: RunSheetRow | null;
  next: RunSheetRow | null;
  columns: readonly RunSheetColumn[];
  guideIndex: number;
  total: number;
  context: RunSheetContext;
  lotName: string;
  chargeTarget: string | null;
  recording: RoastMilestone | null;
  onCharge: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const preCharge = mode !== "ACTIVE";

  return (
    <section
      aria-label={preCharge ? "Ready to charge" : "Current step"}
      className="rule-heavy bg-white"
    >
      <div className="rule-b-hair px-5 py-3.5">
        <span className="text-10 font-bold tracking-eyebrow uppercase text-muted">
          {preCharge ? "Ready to charge" : "Now"}
        </span>
      </div>

      {preCharge ? (
        <div className="grid gap-4 rule-b-hair px-5 py-4 sm:grid-cols-3">
          <Fact label="Coffee" value={lotName} />
          <Fact
            label="Machine · batch profile"
            value={context.profileLabel ?? context.machineName}
          />
          <Fact
            label="Planned weight"
            value={
              context.plannedGrams == null ? null : `${context.plannedGrams} g`
            }
          />
          {/* Only where the accepted plan actually named one. */}
          <Fact label="Charge target" value={chargeTarget} />
        </div>
      ) : null}

      <div className="grid gap-6 px-5 py-5 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <span className="block font-mono text-10 tracking-mono uppercase text-muted">
            Guide step {guideIndex + 1} of {total}
          </span>
          {current ? (
            <>
              <h2 className="mt-2 text-25 leading-tight font-bold tracking-title">
                {current.stage}
              </h2>
              <span className="mt-4 block font-mono text-10 tracking-mono uppercase text-muted">
                {preCharge ? "Starting controls" : "Controls"}
              </span>
              <Controls columns={columns} row={current} large />
              <div className="mt-5">
                <span className="block font-mono text-10 tracking-mono uppercase text-muted">
                  Wait for
                </span>
                <p
                  className="mt-1.5 font-mono text-18 font-bold"
                  data-testid="cue"
                >
                  {current.condition}
                </p>
                {/* Expected range and trajectory belong here when the planner
                    returns them. It returns neither today, so nothing is drawn
                    — see the note on this component. */}
              </div>
              <p className="mt-4 max-w-[60ch] text-12 leading-[1.5] text-muted">
                {current.action}
              </p>
            </>
          ) : (
            <p className="mt-2 text-13 text-muted">
              This plan has no steps to follow.
            </p>
          )}
        </div>

        <div className="rule-l-brown pl-4">
          <span className="block font-mono text-10 tracking-mono uppercase text-muted">
            {preCharge ? "After charge" : "Next"}
          </span>
          {next ? (
            <>
              <h3 className="mt-2 text-18 font-bold tracking-heading">
                {next.stage}
              </h3>
              <p className="mt-1.5 font-mono text-12 text-muted">
                {next.condition}
              </p>
              <Controls columns={columns} row={next} />
            </>
          ) : (
            <p className="mt-2 text-12 text-muted">
              Nothing after this step in the plan.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 rule-t-hair px-5 py-4">
        {preCharge ? (
          <button
            type="button"
            disabled={recording !== null}
            onClick={onCharge}
            className="cursor-pointer rule-ink bg-ink px-5 py-3.5 text-12 font-bold text-paper hover:bg-brown-dark disabled:opacity-40"
          >
            {recording === "CHARGE" ? "Recording…" : "Charge / start roast"}
          </button>
        ) : null}
        {/* Navigation. Creates nothing, sends nothing, records nothing. */}
        <button
          type="button"
          onClick={onBack}
          disabled={guideIndex === 0}
          className="cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-bold disabled:opacity-40"
        >
          ← Previous step
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={guideIndex >= total - 1}
          className="cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-bold disabled:opacity-40"
        >
          Next step →
        </button>
        <span className="text-11 text-muted">
          Moves the guide only. It records nothing about the roast — mark the
          milestones below for that.
        </span>
      </div>
    </section>
  );
}

/**
 * One value per configured control channel, in the machine's own order.
 *
 * There is no Heat/Air/Drum here and never will be — the columns arrive from
 * the accepted plan's machine snapshot. A channel the step does not set reads
 * as an em dash, which is "leave it where it is" and is NOT the same
 * instruction as zero.
 */
function Controls({
  columns,
  row,
  large = false,
}: {
  columns: readonly RunSheetColumn[];
  row: RunSheetRow;
  large?: boolean;
}) {
  if (columns.length === 0) return null;
  return (
    <dl
      className={`mt-4 grid gap-px bg-hair rule-hair ${
        large ? "" : "text-12"
      }`}
      style={{
        gridTemplateColumns: `repeat(${Math.min(columns.length, 4)}, minmax(0, 1fr))`,
      }}
    >
      {row.cells.map((cell, index) => (
        <div key={cell.channelId} data-channel={cell.channelId} className="bg-white px-3 py-2.5">
          <dt className="font-mono text-10 tracking-mono uppercase text-muted">
            {columns[index]?.label}
          </dt>
          <dd
            className={`mt-1 font-mono font-bold ${large ? "text-25" : "text-15"}`}
          >
            {cell.text}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The full accepted plan, as a dense editorial table.
 *
 * COMPLETED ROWS STAY. They are quieter, never hidden: an operator who looked
 * away needs to see what has already gone past to work out where they are, and
 * a table that deletes its own history is the opposite of an orientation aid.
 */
function PlanTable({
  rows,
  columns,
  guideIndex,
}: {
  rows: readonly RunSheetRow[];
  columns: readonly RunSheetColumn[];
  guideIndex: number;
}) {
  const grid = {
    gridTemplateColumns: `18px minmax(120px, 1fr) minmax(150px, 1.3fr) repeat(${columns.length}, minmax(70px, 0.55fr))`,
  };

  return (
    <div className="max-w-[1100px] overflow-x-auto rule-t-heavy">
      <div
        style={grid}
        className="grid min-w-[600px] items-center gap-3 rule-b-ink py-2.5 font-mono text-10 tracking-mono uppercase text-muted"
      >
        <span />
        <span>Stage</span>
        <span>Wait for</span>
        {columns.map((column) => (
          <span key={column.channelId} className="text-right">
            {column.label}
          </span>
        ))}
      </div>

      {rows.map((row, index) => {
        const state =
          index === guideIndex
            ? "current"
            : guideIndex >= 0 && index < guideIndex
              ? "done"
              : "upcoming";
        return (
          <div
            key={row.stepId}
            style={grid}
            data-step={row.stepId}
            data-row-state={state}
            className={`grid min-w-[600px] items-center gap-3 py-3 text-12 ${
              state === "current"
                ? "rule-b-hair border-t border-t-brown bg-surface"
                : state === "done"
                  ? "rule-b-hair text-muted"
                  : "rule-b-hair"
            }`}
          >
            {/* The NOW marker. A 5px square in the accent, in its own track, so
                the current row is findable without reading a word of it. */}
            <span>
              {state === "current" ? (
                <span className="block h-[5px] w-[5px] bg-brown" aria-label="Current step" />
              ) : null}
            </span>
            <b className={state === "current" ? "font-bold" : "font-bold"}>
              {row.stage}
            </b>
            <span className="font-mono text-11">{row.condition}</span>
            {row.cells.map((cell) => (
              <span
                key={cell.channelId}
                data-channel={cell.channelId}
                className="text-right font-mono"
              >
                {cell.text}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div>
      <span className="block font-mono text-10 tracking-mono uppercase text-muted">
        {label}
      </span>
      <b className="mt-1 block text-14 font-bold">{value}</b>
    </div>
  );
}

/**
 * The abort reason, inline.
 *
 * NOT A MODAL — it replaces the observation block rather than covering the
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
    <Section eyebrow="Abort this roast — why?">
      <div className="flex flex-wrap gap-2">
        {ABORT_REASONS.map((reason) => (
          <button
            key={reason.value}
            type="button"
            disabled={busy}
            onClick={() => onAbort(reason.value)}
            className="cursor-pointer rule-ink bg-transparent px-4 py-3 text-11 font-bold hover:border-brown disabled:opacity-40"
          >
            {reason.label}
          </button>
        ))}
      </div>
      <div className="mt-4">
        <button
          type="button"
          onClick={onCancel}
          className="cursor-pointer bg-transparent text-11 text-muted underline"
        >
          Keep roasting
        </button>
      </div>
      <p className="mt-3 text-11 text-muted">
        Everything already marked is kept. An aborted roast does not need a drop.
      </p>
    </Section>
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
    <Section eyebrow="Roast over">
      <p className="text-25 font-bold tracking-title">
        {abort ? "Roast aborted." : "Dropped."}
      </p>
      <p className="mt-3 max-w-[60ch] text-15 leading-[1.45] text-muted">
        {abort
          ? "The marks you made are kept. Add the weight and anything worth noting — the rest can wait."
          : "Add the roasted weight and anything worth noting. Colour, tasting and the curve photo can all wait."}
      </p>
      <button
        type="button"
        onClick={onFinish}
        className="mt-5 cursor-pointer rule-ink bg-ink px-5 py-3.5 text-12 font-bold text-paper hover:bg-brown-dark"
      >
        Finish roast →
      </button>
    </Section>
  );
}
