import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type {
  DeferredWorkItem,
  DeferredWorkItemKind,
  ExperimentConclusion,
  RoastExperiment,
} from "../../../../shared/api/contracts";
import { workItemState, WORK_ITEM_LABEL } from "../../../../entities/roast/work-items";
import { SectionHeading } from "./section-heading";

/**
 * NEXT — what to do with this roast now.
 *
 * Driven by what is ACTUALLY OUTSTANDING, not by which fields happen to be
 * empty. "Every incomplete field is a task" is how a worklist becomes noise
 * nobody reads; a roast with no colour measurement is not a problem unless
 * somebody decided to measure it.
 *
 * Anything that genuinely happens later is a WORK ITEM and lives on the
 * worklist. This section shows the ones attached to this roast, and says
 * plainly which can be done now and which cannot yet.
 */
export function NextSection({
  roastId,
  workItems,
  experiment,
  baselineLabel,
  onConclude,
  onDefer,
  concluding,
  error,
}: {
  roastId: string;
  workItems: readonly DeferredWorkItem[];
  experiment: RoastExperiment | null;
  /** The baseline roast in the roaster's terms, when it is one of this lot's. */
  baselineLabel: string | null;
  onConclude: (conclusion: ExperimentConclusion, taskId: string | null) => void;
  onDefer: (kind: DeferredWorkItemKind, actionableAt: string | null) => void;
  concluding: boolean;
  error: string | null;
}) {
  const open = workItems.filter((item) => item.status === "PENDING");
  const now = Date.now();

  return (
    <section className="flex flex-col">
      <SectionHeading>Next</SectionHeading>

      <div className="flex flex-col gap-2 px-6 pb-4 lg:pr-10 lg:pl-6.5">
        {open.length === 0 ? (
          <p className="text-11 text-dim">Nothing outstanding for this roast.</p>
        ) : (
          open.map((item) => {
            const state = workItemState(item, now);
            return (
              <div
                key={item.id}
                className="grid grid-cols-[1fr_auto] items-baseline gap-3 rule-b-hair py-2"
              >
                <span className="flex flex-col gap-0.5">
                  <span className="text-12 font-semibold">
                    {WORK_ITEM_LABEL[item.kind]}
                  </span>
                  {item.note ? (
                    <span className="text-10 text-muted">{item.note}</span>
                  ) : null}
                </span>
                {/* A task whose date has not arrived is NOT urgent, and does
                    not get the treatment of one. */}
                <span
                  data-work-state={state.kind}
                  className={`shrink-0 text-9 tracking-label uppercase ${
                    state.kind === "ACTIONABLE" ? "text-brass" : "text-dim"
                  }`}
                >
                  {state.label}
                </span>
              </div>
            );
          })
        )}

        <div className="flex flex-wrap gap-1.5 pt-1">
          <Link
            to="/roasts/$roastId/cupping"
            params={{ roastId }}
            search={true}
            resetScroll={false}
            className="cursor-pointer rule-ink px-3 py-2 text-9 font-semibold tracking-label uppercase hover:bg-signal"
          >
            Taste
          </Link>
          <Link
            to="/roasts/$roastId/compare"
            params={{ roastId }}
            search={true}
            resetScroll={false}
            className="cursor-pointer rule-ink px-3 py-2 text-9 font-semibold tracking-label uppercase hover:bg-surface"
          >
            Compare
          </Link>
          <Link
            to="/roasts/$roastId/run-sheet"
            params={{ roastId }}
            search={true}
            resetScroll={false}
            className="cursor-pointer rule-ink px-3 py-2 text-9 font-semibold tracking-label uppercase hover:bg-surface"
          >
            Repeat this plan
          </Link>
        </div>

        <DoLater onDefer={onDefer} busy={concluding} />
      </div>

      {experiment ? (
        <Experiment
          experiment={experiment}
          baselineLabel={baselineLabel}
          task={workItems.find(
            (item) =>
              item.kind === "CONCLUDE_EXPERIMENT" && item.status === "PENDING",
          )}
          onConclude={onConclude}
          busy={concluding}
        />
      ) : null}

      {error ? (
        <p
          role="alert"
          className="px-6 pb-3 font-mono text-11 text-status-resting lg:pr-10 lg:pl-6.5"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}

/**
 * The experiment this roast belongs to.
 *
 * The hypothesis and the intended change sit right beside the conclusion,
 * because a finding recorded away from what it was testing is unreadable six
 * weeks later.
 *
 * A CONCLUSION CHANGES NOTHING AUTOMATICALLY. It does not edit the profile, the
 * plan, or any rule that decides a future roast — it records what this one
 * experiment appeared to show, and a human decides what to do about it.
 */
function Experiment({
  experiment,
  baselineLabel,
  task,
  onConclude,
  busy,
}: {
  experiment: RoastExperiment;
  baselineLabel: string | null;
  task: DeferredWorkItem | undefined;
  onConclude: (conclusion: ExperimentConclusion, taskId: string | null) => void;
  busy: boolean;
}) {
  const concluded = experiment.status === "CONCLUDED";
  return (
    <div className="flex flex-col gap-2 rule-t-hair px-6 py-3.5 lg:pr-10 lg:pl-6.5">
      <span className="text-9 font-semibold tracking-caps uppercase text-muted">
        Experiment
      </span>
      <p className="text-12 leading-snug text-pretty">
        <span className="font-semibold">Hypothesis. </span>
        {experiment.hypothesis}
      </p>
      <p className="text-12 leading-snug text-pretty text-muted">
        <span className="font-semibold">Intended change. </span>
        {experiment.intendedChange}
      </p>
      {/* The baseline sits beside the hypothesis, because a finding read six
          weeks later is unreadable without knowing what it was against. */}
      <p className="text-11 text-muted">
        <span className="tracking-label uppercase">Baseline </span>
        {baselineLabel ?? "another roast"}
      </p>

      {concluded ? (
        <p className="text-12">
          <span className="text-9 tracking-label uppercase text-muted">
            Conclusion{" "}
          </span>
          <span className="font-semibold">
            {experiment.conclusion?.toLowerCase()}
          </span>
          {experiment.conclusionNote ? (
            <span className="text-muted"> · {experiment.conclusionNote}</span>
          ) : null}
        </p>
      ) : (
        <>
          <span className="text-9 font-semibold tracking-caps uppercase text-muted">
            What did this experiment show?
          </span>
          <div className="flex flex-wrap gap-1.5">
            {(["SUPPORTS", "CONTRADICTS", "INCONCLUSIVE"] as const).map(
              (conclusion) => (
                <button
                  key={conclusion}
                  type="button"
                  disabled={busy}
                  onClick={() => onConclude(conclusion, task?.id ?? null)}
                  className="cursor-pointer rule-ink px-3 py-2 text-9 font-semibold tracking-label uppercase hover:bg-surface disabled:opacity-40"
                >
                  {conclusion.toLowerCase()}
                </button>
              ),
            )}
          </div>
          {/* Said plainly, because the opposite belief is the expensive one:
              somebody who thinks a conclusion retunes the machine will stop
              recording honest ones. */}
          <p className="text-10 text-muted">
            Recording a finding. It changes no plan, no profile and no roasting
            rule on its own — you decide what to do about it.
          </p>
          <p className="text-11 text-dim">
            Leaving it open is normal too.
          </p>
        </>
      )}
    </div>
  );
}


/**
 * Postponing something ON PURPOSE.
 *
 * Every task in this app arrives through a control like this one. Nothing is
 * created because a field is empty, because a roast reached DROP, or because
 * some rule decided a coffee has rested long enough — a worklist filled that
 * way grows without bound, never empties, and stops being read.
 *
 * The date is optional and is the roaster's. There is no default rest period,
 * no "taste in seven days", and no invented tomorrow.
 */
/**
 * Worded as the act of postponing, not as the task's name.
 *
 * "Taste later" is what the roaster is choosing to do; "Taste roast" is what
 * the list will call it afterwards. Reusing one label for both would also make
 * the button and the row it creates indistinguishable on screen.
 */
const DEFER_LABEL: Partial<Record<DeferredWorkItemKind, string>> = {
  MEASURE_ROAST_COLOUR: "Measure colour later",
  TASTE_ROAST: "Taste later",
  CONTROLLED_COMPARISON: "Compare later",
  ATTACH_CURVE_SCREENSHOT: "Attach curve later",
  REVIEW_HISTORICAL_SOURCE_STATUS: "Review source later",
};

const DEFERRABLE = Object.keys(DEFER_LABEL) as DeferredWorkItemKind[];

function DoLater({
  onDefer,
  busy,
}: {
  onDefer: (kind: DeferredWorkItemKind, actionableAt: string | null) => void;
  busy: boolean;
}) {
  const [when, setWhen] = useState("");

  return (
    <details className="pt-1">
      <summary
        data-testid="do-later"
        className="cursor-pointer text-9 font-semibold tracking-caps uppercase text-muted"
      >
        Do later
      </summary>
      <div className="flex flex-col gap-2 pt-2">
        <label className="flex items-center gap-2">
          <span className="text-9 tracking-label uppercase text-muted">
            From (optional)
          </span>
          <input
            type="date"
            value={when}
            aria-label="Actionable from"
            onChange={(event) => setWhen(event.target.value)}
            className="rule-b-soft bg-transparent py-1 font-mono text-11 outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {DEFERRABLE.map((kind) => (
            <button
              key={kind}
              type="button"
              disabled={busy}
              // The start of the chosen day, in the roaster's own timezone.
              // Not a time of day the app picked for them.
              onClick={() =>
                onDefer(
                  kind,
                  when === "" ? null : new Date(`${when}T00:00`).toISOString(),
                )
              }
              className="cursor-pointer rule-soft px-2.5 py-1.5 text-9 font-semibold tracking-label uppercase text-muted hover:border-ink hover:text-ink disabled:opacity-40"
            >
              {DEFER_LABEL[kind]}
            </button>
          ))}
        </div>
        <p className="text-10 text-muted">
          Only what you choose. Nothing is added to the worklist for you.
        </p>
      </div>
    </details>
  );
}
