import { useState } from "react";
import { useRoastContext, useRoastDetail } from "../../hooks/use-roast-api";
import { useRoastReview } from "../../hooks/use-roast-review";
import { dtrPct, developmentSeconds, weightLossPct } from "../../lib/roast-metrics";
import { comparisonStrip } from "../../lib/comparison-strip";
import { resolvePlan } from "../../lib/roast-plan";
import { ComparisonStripPanel } from "./comparison-strip-panel";
import { RunSheetView } from "../run-sheet/run-sheet";
import { runSheetForRoast } from "../../lib/run-sheet-for-roast";
import { Modal } from "../../../../shared/ui/modal";
import { RouteNotFound, RoutePending } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import { api } from "../../../../shared/api/client";
import type { PatchRoastRequest, RoastMilestone } from "../../../../shared/api/contracts";
import {
  planTimingSave,
  refusedTimings,
  TIMING_NEEDS_CHARGE_HINT,
  TIMING_WILL_NOT_SAVE_HINT,
  type TimingOperation,
} from "../../lib/timing-save-plan";
import { canonicalEventFor } from "../../../../entities/roast/roast-event";
import { profileById } from "../../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../../entities/roast/machine";
import { EMPTY, formatDayMonth, formatPercent } from "../../../../shared/lib/format";
import {
  appendClockDigit,
  coerceClockDigits,
  formatClock,
  maskClock,
  popClockDigit,
  parseClock,
  parseCelsius,
  parseGrams,
} from "../../../../entities/measurement";
import {
  ROAST_STATUSES,
  ROAST_STATUS_META,
  type RoastStatusValue,
} from "../../../../entities/roast/status";

/**
 * The roast details form, ported from the design's `form()`.
 *
 * This is how a draft roast — logged mid-roast with nothing but a bean and a
 * photo — becomes a real record. It is the only caller of `updateRoast`.
 *
 * The derived strip is live over UNSAVED input, which is the one thing §6
 * permits the frontend to compute. Everything the pane displays afterwards
 * comes back from the API.
 */

type FieldKey =
  | "greenInGrams"
  | "roastedOutGrams"
  | "chargeTempC"
  | "turningPointSeconds"
  | "turningPointTempC"
  | "dryEndSeconds"
  | "dryEndTempC"
  | "firstCrackSeconds"
  | "firstCrackTempC"
  | "dropSeconds"
  | "dropTempC";

type TimingFieldKey = Extract<FieldKey, "firstCrackSeconds" | "dropSeconds">;

const FIELDS: {
  key: FieldKey;
  label: string;
  placeholder: string;
  unit: string;
  kind: "grams" | "celsius" | "clock";
}[] = [
  { key: "greenInGrams", label: "Green in", placeholder: "600", unit: "g", kind: "grams" },
  { key: "roastedOutGrams", label: "Roasted out", placeholder: "512", unit: "g", kind: "grams" },
  { key: "chargeTempC", label: "Charge temp", placeholder: "198", unit: "°C", kind: "celsius" },
  { key: "turningPointSeconds", label: "Turning point", placeholder: "1:04", unit: "min", kind: "clock" },
  { key: "turningPointTempC", label: "TP temp", placeholder: "88", unit: "°C", kind: "celsius" },
  { key: "dryEndSeconds", label: "Dry end", placeholder: "4:52", unit: "min", kind: "clock" },
  { key: "dryEndTempC", label: "Dry end temp", placeholder: "165", unit: "°C", kind: "celsius" },
  { key: "firstCrackSeconds", label: "First crack", placeholder: "8:06", unit: "min", kind: "clock" },
  { key: "firstCrackTempC", label: "FC temp", placeholder: "196", unit: "°C", kind: "celsius" },
  { key: "dropSeconds", label: "Drop", placeholder: "9:44", unit: "min", kind: "clock" },
  { key: "dropTempC", label: "Drop temp", placeholder: "207", unit: "°C", kind: "celsius" },
];

const parseField = (kind: "grams" | "celsius" | "clock", raw: string) =>
  kind === "clock"
    ? parseClock(raw)
    : kind === "grams"
      ? parseGrams(raw)
      : parseCelsius(raw);

export function RoastEditForm({
  roastId,
  onDismiss,
}: {
  roastId: string;
  onDismiss: () => void;
}) {
  const detail = useRoastDetail(roastId);
  const options = useRoastContext();
  const review = useRoastReview(roastId);
  const roast = detail.data;
  const { loading, error } = detail;
  const [saving, setSaving] = useState(false);
  const [executionSaving, setExecutionSaving] = useState(false);
  const [operationError, setOperationError] = useState<Error | null>(null);
  /**
   * Only ever set when the roast saved and an event write then FAILED for a
   * reason nobody predicted. A refusal the form already warned about is not a
   * surprise and does not belong here — see the hint at the control.
   */
  const [timingNotice, setTimingNotice] = useState<string | null>(null);

  const [draft, setDraft] = useState<Partial<Record<FieldKey | "origin", string>>>({});
  /**
   * The digits behind each time field, held APART from what the box shows.
   *
   * The rendering pads: "4" shows as "4:00", whose digits are "400". Reading
   * the display back would inflate a one-digit buffer to three, and the next
   * keystroke would produce 40:05 where the roaster meant 4:50. So the buffer
   * is the state and the m:ss text is only ever a view of it — which is also
   * what keeps this clear of the mid-keystroke reformat HANDOFF.md §6 records.
   *
   * Undefined means untouched, and the digits then come from the saved value,
   * which is canonical and reads back exactly.
   */
  const [timeDigits, setTimeDigits] = useState<Partial<Record<FieldKey, string>>>({});
  const [roasterId, setRoasterId] = useState<string | null>(null);
  const [status, setStatus] = useState<RoastStatusValue | null>(null);
  const [runSheetOpen, setRunSheetOpen] = useState(false);

  if (error) {
    return (
      <Modal onDismiss={onDismiss} width="max-w-[900px]">
        <AppErrorBoundary error={error} />
      </Modal>
    );
  }
  if (loading && !roast) {
    return (
      <Modal onDismiss={onDismiss} width="max-w-[900px]">
        <RoutePending />
      </Modal>
    );
  }
  if (!roast) {
    return (
      <Modal onDismiss={onDismiss} width="max-w-[900px]">
        <RouteNotFound title="No such roast." />
      </Modal>
    );
  }

  /** Server value until the field is touched, local draft after. */
  const shown = (key: FieldKey): string => {
    const local = draft[key];
    if (local !== undefined) return local;
    const stored =
      key === "firstCrackSeconds"
        ? roast.timing.firstCrackSeconds
        : key === "dropSeconds"
          ? roast.timing.dropSeconds
          : roast[key];
    if (stored == null) return "";
    const field = FIELDS.find((f) => f.key === key);
    return field?.kind === "clock" ? formatClock(stored) : String(stored);
  };

  /**
   * The digit buffer for a time field. Falls back to the saved value, which is
   * canonical `m:ss` and so reads back exactly — unlike a half-typed one.
   */
  const digitsFor = (key: FieldKey): string =>
    timeDigits[key] ?? coerceClockDigits(shown(key));

  const valueOf = (key: FieldKey): number | undefined => {
    const field = FIELDS.find((f) => f.key === key);
    if (!field) return undefined;
    const raw = shown(key);
    return raw === "" ? undefined : parseField(field.kind, raw);
  };

  const storedValueOf = (key: FieldKey): number | null =>
    key === "firstCrackSeconds"
      ? roast.timing.firstCrackSeconds
      : key === "dropSeconds"
        ? roast.timing.dropSeconds
        : roast[key] ?? null;

  /** A touched field is dirty only while its parsed value differs from storage. */
  const fieldChanged = (key: FieldKey): boolean =>
    draft[key] !== undefined && (valueOf(key) ?? null) !== storedValueOf(key);

  const preview = {
    greenInGrams: valueOf("greenInGrams") ?? null,
    roastedOutGrams: valueOf("roastedOutGrams") ?? null,
    firstCrackSeconds: valueOf("firstCrackSeconds") ?? null,
    dropSeconds: valueOf("dropSeconds") ?? null,
    // Read by the comparison strip only; the ledger above does not use them.
    dryEndSeconds: valueOf("dryEndSeconds") ?? null,
    firstCrackTempC: valueOf("firstCrackTempC") ?? null,
    dropTempC: valueOf("dropTempC") ?? null,
  };

  const currentStatus = status ?? (roast.status as RoastStatusValue);
  const currentRoasterId = roasterId ?? roast.roaster?.id ?? null;
  const activeRoasters = (options.data?.machines ?? []).filter(
    (r) => r.active || r.id === roast.roaster?.id,
  );

  /**
   * The moment CHARGE was actually observed, or null when nobody observed one.
   *
   * The single fact that decides whether an offset can become an event. A roast
   * whose timing arrived as legacy numbers has none and never can: there has
   * only ever been a legacy charge TEMPERATURE, never a charge TIME.
   */
  const chargeOccurredAt =
    canonicalEventFor(review.events, "CHARGE")?.occurredAt ?? null;

  const TIMING_FIELDS: readonly {
    key: TimingFieldKey;
    milestone: Extract<RoastMilestone, "FIRST_CRACK_START" | "DROP">;
    label: string;
  }[] = [
    { key: "firstCrackSeconds", milestone: "FIRST_CRACK_START", label: "First crack" },
    { key: "dropSeconds", milestone: "DROP", label: "Drop" },
  ];

  /** Decided on plain data, BEFORE anything is written. See timing-save-plan. */
  const timingPlan = () =>
    planTimingSave(
      TIMING_FIELDS.map((field) => {
        const existing = canonicalEventFor(review.events, field.milestone);
        return {
          ...field,
          changed: fieldChanged(field.key),
          desired: valueOf(field.key) ?? null,
          existing: existing
            ? {
                id: existing.id,
                atSeconds: existing.atSeconds,
                captureSource: existing.captureSource,
              }
            : null,
        };
      }),
      chargeOccurredAt,
    );

  /**
   * What to say at a timing control, from the SAME plan the save will act on.
   *
   * Two different sentences for two different situations, because they are not
   * equally urgent. Before anything is typed, this is a property of the roast
   * worth knowing. Once a value has been entered that cannot be anchored, it is
   * a fact about THAT VALUE, and it has to be unmissable — it is the last
   * moment the operator can do something about it.
   */
  const timingHintFor = (key: FieldKey): string | null => {
    if (!TIMING_FIELDS.some((field) => field.key === key)) return null;
    if (chargeOccurredAt !== null) return null;
    return refusedTimings(timingPlan()).some(
      (operation) => operation.edit.key === key,
    )
      ? TIMING_WILL_NOT_SAVE_HINT
      : TIMING_NEEDS_CHARGE_HINT;
  };

  /** Executes only what the plan already established is possible. */
  const applyTiming = async (operation: TimingOperation) => {
    if (operation.kind === "RETRACT")
      await api.retractRoastEvent(roast.id, operation.eventId);
    else if (operation.kind === "REPLACE") {
      if (operation.correctEventId === null)
        await api.recordRoastEvent(roast.id, {
          milestone: operation.edit.milestone as Extract<
            RoastMilestone,
            "FIRST_CRACK_START" | "DROP"
          >,
          occurredAt: operation.occurredAt,
          captureSource: "ENTERED_AFTERWARD",
        });
      else
        await api.correctRoastEvent(roast.id, operation.correctEventId, {
          occurredAt: operation.occurredAt,
        });
    }
  };

  /**
   * TWO SAVE CONCERNS, NOT ONE.
   *
   * Ordinary roast fields are things somebody is asserting about the record.
   * First crack and drop are OBSERVATIONS, and an observation the app cannot
   * anchor to a real charge time is one it refuses to write. Those are separate
   * questions, and the old order answered them together: the timing sync ran
   * first and threw, so a status change with nothing to do with first crack
   * died alongside it.
   *
   * The plan is now made up front, on plain data, with no side effects. What is
   * possible happens; what is impossible is skipped and SAID OUT LOUD. Nothing
   * here invents a charge, an occurredAt, or a classification.
   */
  const save = async (nextStatus: RoastStatusValue) => {
    if (saving) return;
    setSaving(true);
    setOperationError(null);
    setTimingNotice(null);

    const input: PatchRoastRequest = { status: nextStatus };
    for (const field of FIELDS) {
      if (field.key === "firstCrackSeconds" || field.key === "dropSeconds") continue;
      if (!fieldChanged(field.key)) continue;
      input[field.key] = valueOf(field.key) ?? null;
    }
    if (roasterId !== null && roasterId !== roast.roaster?.id)
      input.roasterId = currentRoasterId;

    const plan = timingPlan();

    // The ordinary save first, and on its own. If it fails, nothing has been
    // written anywhere — the plan above touched nothing — so this is an
    // ordinary failure and is reported as one.
    try {
      await api.patchRoast(roast.id, input);
    } catch (reason) {
      setOperationError(reason instanceof Error ? reason : new Error("Roast update failed."));
      setSaving(false);
      return;
    }

    // Then the timing operations the plan found possible. A failure HERE is a
    // partial save, and claiming otherwise in either direction would be a lie.
    try {
      for (const operation of plan) await applyTiming(operation);
    } catch (reason) {
      setTimingNotice(
        `The roast was saved. Its timing changes were not: ${
          reason instanceof Error ? reason.message : "the timing could not be written."
        }`,
      );
      setSaving(false);
      return;
    }

    // THE DIALOG CLOSING IS WHAT "SAVED" LOOKS LIKE in this app, and it has to
    // keep meaning that. Holding it open on a refusal made a successful save
    // indistinguishable from a failed one — the operator reads the dialog, not
    // the sentence inside it. What the refusal deserved was to be said BEFORE
    // Save, at the control, which is where it is now said.
    setSaving(false);
    onDismiss();
  };

  // The strip runs against the PREVIEW, not the saved roast, so correcting a
  // dry end moves the drying delta while you are still typing. That is the one
  // place §6 allows client-side derivation — nothing here is persisted.
  const batchProfile = profileById(M10_CONFIG, roast.machineBatchProfileId);
  const plan = resolvePlan(roast.plan, batchProfile);
  const strip = comparisonStrip(
    {
      dryEndSeconds: preview.dryEndSeconds,
      firstCrackSeconds: preview.firstCrackSeconds,
      firstCrackTempC: preview.firstCrackTempC,
      dropTempC: preview.dropTempC,
      greenInGrams: preview.greenInGrams,
      roastedOutGrams: preview.roastedOutGrams,
      execution: roast.execution,
    },
    plan,
  );

  // Null when the roast has neither a plan nor a recorded batch profile —
  // there is nothing to build a sheet from, and one built from nothing would
  // look exactly like one built from something.
  const built = runSheetForRoast({ ...roast, batchProfile });

  const derived: { label: string; value: string }[] = [
    {
      label: "Weight loss",
      value: (() => {
        const pct = weightLossPct(preview);
        return pct === undefined ? EMPTY : formatPercent(pct);
      })(),
    },
    {
      label: "Total time",
      value: preview.dropSeconds ? formatClock(preview.dropSeconds) : EMPTY,
    },
    {
      label: "Dev time",
      value: (() => {
        const dev = developmentSeconds(preview);
        return dev === undefined ? EMPTY : formatClock(dev);
      })(),
    },
    {
      label: "DTR",
      value: (() => {
        const pct = dtrPct(preview);
        return pct === undefined ? EMPTY : formatPercent(pct);
      })(),
    },
  ];

  return (
    <Modal onDismiss={onDismiss} labelledBy="roast-edit-title" width="max-w-[900px]">
      <div className="grid grid-cols-[1fr_auto] items-end gap-5 rule-b-heavy px-6 pt-7 pb-5 sm:px-8">
        <div className="flex flex-col gap-2">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Batch {roast.batch} · {formatDayMonth(roast.roastDate)} ·{" "}
            {ROAST_STATUS_META[currentStatus].label}
          </span>
          <span id="roast-edit-title" className="text-38 leading-none font-bold tracking-title">
            Roast details
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="cursor-pointer rule-ink bg-transparent px-5 py-3.5 text-11 font-semibold tracking-label-md uppercase hover:bg-signal"
        >
          Close
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 rule-b-ink px-6 py-6 sm:grid-cols-[1.4fr_1fr_1fr] sm:px-8">
        <label className="flex flex-col gap-2">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Bean / lot
          </span>
          <span className="rule-b-ink py-2 text-20 font-semibold">
            {roast.greenLot.name}
          </span>
        </label>
        <div className="flex flex-col gap-2">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Processing — from the lot
          </span>
          <span className="rule-b-soft py-2.5 text-20 font-medium text-brass">
            {roast.greenLot.process ?? EMPTY}
          </span>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Origin
          </span>
          <span className="rule-b-soft py-2.5 text-20">
            {roast.greenLot.origin ?? EMPTY}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-3 rule-b-ink px-6 py-5 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Roaster
        </span>
        <div className="flex flex-wrap gap-2">
          {activeRoasters.map((machine) => (
            <button
              key={machine.id}
              type="button"
              onClick={() => setRoasterId(machine.id)}
              className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-md uppercase ${
                currentRoasterId === machine.id
                  ? "bg-ink text-paper"
                  : "bg-transparent"
              }`}
            >
              {machine.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-5 rule-b-ink px-6 py-6 sm:grid-cols-5 sm:px-8">
        {FIELDS.map((field) => (
          // The hint sits OUTSIDE the label, in a wrapper that takes the grid
          // cell. A label names its field by its own text content, so putting
          // the hint inside would rename the field to include it.
          <div key={field.key} className="flex flex-col gap-1.5">
            <label className="flex flex-col gap-1.5">
              <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
                {field.label}
              </span>
              <span className="flex items-baseline gap-1.5 rule-b-soft focus-within:border-ink">
                <input
                  value={shown(field.key)}
                  // A time is typed as DIGITS and rendered as m:ss — `452` is
                  // 4:52. Before this, `parseClock` rejected `452` outright and
                  // the roast saved a null with nothing said about it.
                  //
                  // Driven from keydown rather than from the changed value,
                  // because the box's own text cannot be read back reliably: the
                  // padding adds digits nobody typed.
                  onKeyDown={
                    field.kind === "clock"
                      ? (event) => {
                          if (event.metaKey || event.ctrlKey || event.altKey) return;
                          const isDigit = /^\d$/.test(event.key);
                          const isDelete =
                            event.key === "Backspace" || event.key === "Delete";
                          // Any other printable character is swallowed, colon
                          // included: someone typing "4:52" out of habit gets
                          // 4:52, not 400:52. Navigation keys have longer names
                          // and pass straight through.
                          if (!isDigit && !isDelete) {
                            if (event.key.length === 1) event.preventDefault();
                            return;
                          }
                          event.preventDefault();
                          const current = digitsFor(field.key);
                          const next = isDigit
                            ? appendClockDigit(current, event.key)
                            : popClockDigit(current);
                          setTimeDigits((state) => ({ ...state, [field.key]: next }));
                          setDraft((state) => ({
                            ...state,
                            [field.key]: maskClock(next),
                          }));
                        }
                      : undefined
                  }
                  onChange={(event) => {
                    if (field.kind !== "clock") {
                      setDraft((current) => ({
                        ...current,
                        [field.key]: event.target.value,
                      }));
                      return;
                    }
                    // Only a paste or a select-all-delete reaches here; ordinary
                    // typing was handled above. Both arrive as a whole string,
                    // which is exactly what coerce is for.
                    const next = coerceClockDigits(event.target.value);
                    setTimeDigits((state) => ({ ...state, [field.key]: next }));
                    setDraft((state) => ({
                      ...state,
                      [field.key]: maskClock(next),
                    }));
                  }}
                  {...(timingHintFor(field.key)
                    ? { "aria-describedby": `${field.key}-hint` }
                    : {})}
                  placeholder={field.placeholder}
                  // Numeric for a time too: the colon comes from the mask and is
                  // never typed, so a phone should offer the digit pad.
                  inputMode="numeric"
                  className="w-full min-w-0 bg-transparent py-2 font-mono text-15 outline-none"
                />
                <span className="text-10 text-muted">{field.unit}</span>
              </span>
            </label>
            {/* THE LIMIT, BEFORE SAVE RATHER THAN AFTER IT. The box stays
                editable on purpose: the stored value is real history and must
                keep showing, and CLEARING one is still a legitimate thing to
                do — it withdraws a claim rather than making one. Disabling the
                field would take that away to prevent a narrower problem. */}
            {timingHintFor(field.key) ? (
              <span id={`${field.key}-hint`} className="text-10 text-dim">
                {timingHintFor(field.key)}
              </span>
            ) : null}
          </div>
        ))}
      </div>

      {/* Live over unsaved input only — §6. The pane reads the API's values. */}
      <dl className="grid grid-cols-2 gap-4 rule-b-ink bg-surface px-6 py-5 sm:grid-cols-4 sm:px-8">
        {derived.map((item) => (
          <div key={item.label} className="flex flex-col gap-1">
            <dt className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              {item.label}
            </dt>
            <dd className="font-mono text-22">{item.value}</dd>
          </div>
        ))}
      </dl>

      <ComparisonStripPanel
        strip={strip}
        execution={roast.execution}
        onRunSheet={() => setRunSheetOpen(true)}
        onExecution={(value) => {
          if (executionSaving) return;
          setExecutionSaving(true);
          setOperationError(null);
          void api
            .setRoastExecution(roast.id, { execution: value })
            .then(async () => {
              await Promise.all([detail.reload(), review.reload()]);
            })
            .catch((reason: unknown) =>
              setOperationError(
                reason instanceof Error ? reason : new Error("Execution update failed."),
              ),
            )
            .finally(() => setExecutionSaving(false));
        }}
      />

      <div className="flex flex-col gap-3 rule-b-ink px-6 py-5 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Status
        </span>
        <div className="flex flex-wrap gap-2">
          {ROAST_STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatus(value)}
              className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-md uppercase ${
                currentStatus === value ? "bg-ink text-paper" : "bg-transparent"
              }`}
            >
              {ROAST_STATUS_META[value].label}
            </button>
          ))}
        </div>
      </div>

      {operationError ? (
        <p className="px-6 py-3 font-mono text-12 text-status-resting sm:px-8">
          {operationError.message}
        </p>
      ) : null}

      {/* Not an error tone: the roast saved. This states, in the operator's own
          vocabulary, exactly which timings did not and why nothing was made up
          to make them fit. */}
      {timingNotice ? (
        <p
          role="status"
          className="px-6 py-3 font-mono text-12 text-muted sm:px-8"
        >
          {timingNotice}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-3 px-6 py-5 sm:px-8">
        <button
          type="button"
          onClick={() => void save("RESTING")}
          disabled={saving}
          className="cursor-pointer rule-ink px-5 py-3.5 text-10 font-semibold tracking-label-lg uppercase disabled:opacity-50"
        >
          Save as resting
        </button>
        <button
          type="button"
          onClick={() => void save("READY")}
          disabled={saving}
          className="cursor-pointer bg-ink px-5 py-3.5 text-10 font-semibold tracking-label-lg uppercase text-paper hover:bg-brass disabled:opacity-50"
        >
          Save as ready
        </button>
      </div>

      {runSheetOpen && built ? (
        // Stays a sub-overlay rather than a link to the route: navigating away
        // from a half-filled form to read a document would discard the edits.
        // No `onStart` — this roast is already over.
        <RunSheetView
          sheet={built.sheet}
          onDismiss={() => setRunSheetOpen(false)}
        />
      ) : null}
    </Modal>
  );
}
