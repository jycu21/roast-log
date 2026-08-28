import { useState } from "react";
import { useRoastDetail } from "../../hooks/use-roast-api";
import { useRoastReview } from "../../hooks/use-roast-review";
import { Modal } from "../../../../shared/ui/modal";
import { RoutePending, RouteNotFound } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import { EMPTY, formatDayMonth } from "../../../../shared/lib/format";
import { formatClock } from "../../../../entities/measurement";
import {
  COMPARISON_BLINDING,
  COMPARISON_RESULTS,
  EVALUATION_METHODS,
  restDaysBetween,
  type ComparisonBlinding,
  type ComparisonResult,
  type EvaluationMethod,
} from "../../../../entities/roast/roast-comparison";
import { api } from "../../../../shared/api/client";
import { formatDtr, formatWeightLoss } from "../../lib/roast-metrics";

/**
 * A controlled comparison, first version — deliberately small.
 *
 * IT STARTS FROM ROAST RECORDS. Roast A is the one already open, and B is
 * picked from the same lot's other batches. Nobody types an id: the roasts are
 * the things being compared, so they are what you choose between.
 *
 * It compares what was MEASURED, and the measurements stay where they are: the
 * table below is READ-ONLY, and saving a comparison copies none of it. What is
 * saved is the part that exists nowhere else — how the two were tasted, whether
 * the taster knew which was which, when, and what they concluded.
 *
 * NOTHING IS COMPUTED. No combined score, no winner the app picks, no reference
 * promoted, no calibration. A saved comparison is one person's assessment on
 * one day, and it stays that.
 */
export function CompareRoasts({
  roastId,
  onDismiss,
}: {
  roastId: string;
  onDismiss: () => void;
}) {
  const [otherId, setOtherId] = useState<string | null>(null);

  const left = useRoastDetail(roastId);
  const roast = left.data;
  const right = useRoastDetail(otherId);
  // Only to find the task this comparison may have been deferred to. The
  // pane's own facts all come from the two roast records.
  const review = useRoastReview(roastId);

  if (left.error)
    return (
      <Modal onDismiss={onDismiss}>
        <AppErrorBoundary error={left.error} />
      </Modal>
    );
  if (left.loading && !roast)
    return (
      <Modal onDismiss={onDismiss}>
        <RoutePending />
      </Modal>
    );
  if (!roast)
    return (
      <Modal onDismiss={onDismiss}>
        <RouteNotFound title="No such roast." />
      </Modal>
    );

  const options = roast.siblings;
  const other = right.data;
  const task = review.review?.workItems.find(
    (item) => item.kind === "CONTROLLED_COMPARISON" && item.status === "PENDING",
  );

  return (
    <Modal onDismiss={onDismiss} labelledBy="compare-title" width="max-w-[720px]">
      <div className="grid grid-cols-[1fr_auto] items-end gap-5 rule-b-heavy px-6 pt-6 pb-5 sm:px-8">
        <div className="flex flex-col gap-2">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-brass">
            Controlled comparison
          </span>
          <h2 id="compare-title" className="text-30 leading-none font-bold tracking-heading">
            {roast.greenLot.name}
          </h2>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="cursor-pointer rule-ink bg-transparent px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase"
        >
          Close
        </button>
      </div>

      <div className="flex flex-col gap-2 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps uppercase text-muted">
          Compare batch {roast.batch} with
        </span>
        {options.length === 0 ? (
          <p className="text-11 text-dim">
            This lot has no other roasts to compare against.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {options.map((node) => (
              <button
                key={node.id}
                type="button"
                aria-pressed={otherId === node.id}
                onClick={() => setOtherId(node.id)}
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase ${
                  otherId === node.id ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                Batch {node.batch}
              </button>
            ))}
          </div>
        )}
      </div>

      {other ? (
        <div className="flex flex-col px-6 py-4 sm:px-8">
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-5 rule-b-ink pb-1.5">
            <span className="text-8 font-semibold tracking-caps uppercase text-muted" />
            <span className="w-20 text-right text-8 font-semibold tracking-caps uppercase text-muted">
              {roast.batch}
            </span>
            <span className="w-20 text-right text-8 font-semibold tracking-caps uppercase text-muted">
              {other.batch}
            </span>
          </div>
          {rows(roast, other).map((row) => (
            <div
              key={row.label}
              className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-5 rule-b-hair py-2"
            >
              <span className="text-12">{row.label}</span>
              <span className="w-20 text-right font-mono text-12">{row.a}</span>
              <span className="w-20 text-right font-mono text-12">{row.b}</span>
            </div>
          ))}
          <p className="pt-3 text-10 text-muted">
            Measured facts, side by side. Which one is better is not a question
            this table answers.
          </p>

          <SaveComparison
            roastA={roast}
            roastB={other}
            taskId={task?.id ?? null}
            onSaved={() => void review.reload()}
          />
        </div>
      ) : (
        <p className="px-6 py-6 text-12 text-muted sm:px-8">
          Pick a batch to compare against.
        </p>
      )}
    </Modal>
  );
}

interface Comparable {
  roastDate: string;
  timing: { firstCrackSeconds: number | null; dropSeconds: number | null };
  metrics: {
    dtrPct: number | null;
    weightLossPct: number | null;
    deltaBtC: number | null;
  };
}

const rows = (a: Comparable, b: Comparable) => {
  const clock = (value: number | null | undefined) =>
    value == null ? EMPTY : formatClock(value);
  const degrees = (value: number | null | undefined) =>
    value == null ? EMPTY : `${value.toFixed(1)}°C`;
  return [
    { label: "Roasted", a: formatDayMonth(a.roastDate), b: formatDayMonth(b.roastDate) },
    { label: "First crack", a: clock(a.timing.firstCrackSeconds), b: clock(b.timing.firstCrackSeconds) },
    { label: "Drop", a: clock(a.timing.dropSeconds), b: clock(b.timing.dropSeconds) },
    { label: "DTR", a: formatDtr(a.metrics.dtrPct), b: formatDtr(b.metrics.dtrPct) },
    {
      label: "Weight loss",
      a: formatWeightLoss(a.metrics.weightLossPct),
      b: formatWeightLoss(b.metrics.weightLossPct),
    },
    { label: "ΔBT", a: degrees(a.metrics.deltaBtC), b: degrees(b.metrics.deltaBtC) },
  ];
};


/**
 * The part of a comparison that is not already recorded somewhere else.
 *
 * Deliberately five fields. Everything measurable about either roast is above
 * this form and stays owned by its own record — offering an editable copy here
 * would create a second version of a number that already exists, and the copy
 * is the one that goes stale.
 *
 * The result is the taster's, in their words: preferred one, preferred the
 * other, could not tell them apart, or the comparison did not answer it. There
 * is no score, and saving changes nothing about either roast.
 */
function SaveComparison({
  roastA,
  roastB,
  taskId,
  onSaved,
}: {
  roastA: { id: string; batch: string; roastDate: string };
  roastB: { id: string; batch: string; roastDate: string };
  taskId: string | null;
  onSaved: () => void;
}) {
  const [method, setMethod] = useState<EvaluationMethod>("CUPPING");
  const [blinding, setBlinding] = useState<ComparisonBlinding>("BLIND");
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [when, setWhen] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Remembers whether a task was completed WITH the save. Reading the prop
  // afterwards would be wrong: the reload that follows a successful save is
  // what makes the pending task disappear, so the message would always end up
  // claiming there was no task.
  const [saved, setSaved] = useState<"alone" | "with-task" | null>(null);

  const evaluatedAt = new Date(`${when}T12:00`).toISOString();
  // Derived from the dates that are already recorded, never stored beside them.
  const rested = (roastDate: string) => {
    const days = restDaysBetween(roastDate, evaluatedAt);
    return days === null ? EMPTY : `${days} d`;
  };

  const save = () => {
    if (result === null || saving) return;
    setSaving(true);
    setError(null);
    void api
      .createComparison({
        roastAId: roastA.id,
        roastBId: roastB.id,
        evaluationMethod: method,
        blindVsKnown: blinding,
        evaluatedAt,
        result,
        note: note.trim() || null,
        ...(taskId ? { taskId } : {}),
      })
      .then(() => {
        setSaved(taskId ? "with-task" : "alone");
        onSaved();
      })
      .catch((reason: unknown) =>
        setError(
          reason instanceof Error ? reason.message : "That could not be saved.",
        ),
      )
      .finally(() => setSaving(false));
  };

  if (saved !== null)
    return (
      <p role="status" className="pt-4 text-12">
        <span className="font-semibold">Comparison saved.</span>{" "}
        <span className="text-muted">
          {saved === "with-task"
            ? "The task that asked for it is done."
            : "It records what you found, and nothing else."}
        </span>
      </p>
    );

  return (
    <div className="flex flex-col gap-3 rule-t-ink pt-4">
      <span className="text-9 font-semibold tracking-caps uppercase text-muted">
        How you tasted them
      </span>

      <Choice
        label="Method"
        options={EVALUATION_METHODS}
        value={method}
        onChange={setMethod}
      />
      <Choice
        label="Blind or known"
        options={COMPARISON_BLINDING}
        value={blinding}
        onChange={setBlinding}
      />

      <label className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-9 tracking-label uppercase text-muted">
          Tasted on
        </span>
        <input
          type="date"
          value={when}
          aria-label="Tasted on"
          onChange={(event) => setWhen(event.target.value)}
          className="rule-b-soft bg-transparent py-1 font-mono text-11 outline-none"
        />
        <span className="font-mono text-10 text-muted">
          rested {rested(roastA.roastDate)} · {rested(roastB.roastDate)}
        </span>
      </label>

      <Choice
        label="What you found"
        options={COMPARISON_RESULTS}
        value={result}
        onChange={setResult}
        display={(option) =>
          option === "PREFERRED_A"
            ? `Batch ${roastA.batch}`
            : option === "PREFERRED_B"
              ? `Batch ${roastB.batch}`
              : option === "NO_DIFFERENCE"
                ? "No difference"
                : "Inconclusive"
        }
      />

      <label className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-9 tracking-label uppercase text-muted">
          Note
        </span>
        <input
          value={note}
          aria-label="Comparison note"
          onChange={(event) => setNote(event.target.value)}
          placeholder="Cleaner through the finish"
          className="flex-1 rule-b-soft bg-transparent py-1 text-12 outline-none"
        />
      </label>

      {error ? (
        <p role="alert" className="font-mono text-11 text-status-resting">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <p className="text-10 text-muted">
          Saved as your assessment. It promotes no reference and retunes
          nothing.
        </p>
        <button
          type="button"
          onClick={save}
          disabled={result === null || saving}
          className="shrink-0 cursor-pointer bg-ink px-4 py-2.5 text-10 font-semibold tracking-label-lg uppercase text-paper disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save comparison"}
        </button>
      </div>
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  display,
}: {
  label: string;
  options: readonly T[];
  value: T | null;
  onChange: (next: T) => void;
  display?: (option: T) => string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-28 shrink-0 text-9 tracking-label uppercase text-muted">
        {label}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={`cursor-pointer rule-ink px-3 py-1.5 text-9 font-semibold tracking-label uppercase ${
              value === option ? "bg-ink text-paper" : "bg-transparent"
            }`}
          >
            {display ? display(option) : option.toLowerCase()}
          </button>
        ))}
      </div>
    </div>
  );
}
