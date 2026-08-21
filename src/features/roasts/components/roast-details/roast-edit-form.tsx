import { useState } from "react";
import { useMutation, useQuery } from "@apollo/client/react";
import {
  RoastDetailQuery,
  RoastEditOptionsQuery,
  UpdateRoastMutation,
  SetRoastExecutionMutation,
  SetAdvisorStateMutation,
} from "../../graphql/roasts.graphql";
import { dtrPct, developmentSeconds, weightLossPct } from "../../lib/roast-metrics";
import { comparisonStrip } from "../../lib/comparison-strip";
import { resolvePlan } from "../../lib/roast-plan";
import { advisorCard } from "../../lib/advisor";
import { ComparisonStripPanel } from "./comparison-strip-panel";
import { AdvisorPanel } from "./advisor-card";
import { RunSheetView } from "../run-sheet/run-sheet";
import { buildRunSheet } from "../../lib/run-sheet";
import { Modal } from "../../../../shared/ui/modal";
import { RouteNotFound, RoutePending } from "../../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../../shared/errors/app-error-boundary";
import { onSaved } from "../../../../shared/lib/on-saved";
import { EMPTY, formatDayMonth, formatPercent } from "../../../../shared/lib/format";
import { formatClock, parseClock, parseCelsius, parseGrams } from "../../../../entities/measurement";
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
  | "firstCrackSeconds"
  | "firstCrackTempC"
  | "dropSeconds"
  | "dropTempC";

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
  const { data, loading, error } = useQuery(RoastDetailQuery, {
    variables: { id: roastId },
  });
  const options = useQuery(RoastEditOptionsQuery);
  const [updateRoast, saveState] = useMutation(UpdateRoastMutation);
  const [setExecution, executionState] = useMutation(SetRoastExecutionMutation);
  const [setAdvisor, advisorState] = useMutation(SetAdvisorStateMutation);

  const roast = data?.roast;

  const [draft, setDraft] = useState<Partial<Record<FieldKey | "origin", string>>>({});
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
  if (loading && !data) {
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
    const stored = roast[key];
    if (stored == null) return "";
    const field = FIELDS.find((f) => f.key === key);
    return field?.kind === "clock" ? formatClock(stored) : String(stored);
  };

  const valueOf = (key: FieldKey): number | undefined => {
    const field = FIELDS.find((f) => f.key === key);
    if (!field) return undefined;
    const raw = shown(key);
    return raw === "" ? undefined : parseField(field.kind, raw);
  };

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
  const activeRoasters = (options.data?.roasters ?? []).filter(
    (r) => r.active || r.id === roast.roaster?.id,
  );

  const save = (nextStatus: RoastStatusValue) => {
    const input: Record<string, unknown> = { id: roast.id, status: nextStatus };
    for (const field of FIELDS) input[field.key] = valueOf(field.key) ?? null;
    if (currentRoasterId) input["roasterId"] = currentRoasterId;

    onSaved(updateRoast({ variables: { input: input as never } }), () =>
      onDismiss(),
    );
  };

  // The strip runs against the PREVIEW, not the saved roast, so correcting a
  // dry end moves the drying delta while you are still typing. That is the one
  // place §6 allows client-side derivation — nothing here is persisted.
  const plan = resolvePlan(roast.plan, roast.greenLot.heatTolerance);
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

  const advisor = advisorCard({
    primaryOutcome: roast.cupping?.primaryOutcome,
    stalled: roast.execution === "STALLED",
    state: roast.advisor?.state ?? "PENDING",
  });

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
          <label key={field.key} className="flex flex-col gap-1.5">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              {field.label}
            </span>
            <span className="flex items-baseline gap-1.5 rule-b-soft focus-within:border-ink">
              <input
                value={shown(field.key)}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
                placeholder={field.placeholder}
                inputMode={field.kind === "clock" ? "text" : "numeric"}
                className="w-full min-w-0 bg-transparent py-2 font-mono text-15 outline-none"
              />
              <span className="text-10 text-muted">{field.unit}</span>
            </span>
          </label>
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
        onExecution={(value) =>
          onSaved(
            setExecution({
              variables: { input: { roastId: roast.id, execution: value } },
            }),
            () => undefined,
          )
        }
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

      {advisor ? (
        <AdvisorPanel
          advisor={advisor}
          busy={advisorState.loading}
          onAccept={() =>
            onSaved(
              setAdvisor({
                variables: { input: { roastId: roast.id, state: "ACCEPTED" } },
              }),
              () => undefined,
            )
          }
          onDismiss={() =>
            onSaved(
              setAdvisor({
                variables: { input: { roastId: roast.id, state: "DISMISSED" } },
              }),
              () => undefined,
            )
          }
        />
      ) : null}

      {saveState.error ?? executionState.error ?? advisorState.error ? (
        <p className="px-6 py-3 font-mono text-12 text-status-resting sm:px-8">
          {
            (saveState.error ?? executionState.error ?? advisorState.error)
              ?.message
          }
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-3 px-6 py-5 sm:px-8">
        <button
          type="button"
          onClick={() => save("RESTING")}
          disabled={saveState.loading}
          className="cursor-pointer rule-ink px-5 py-3.5 text-10 font-semibold tracking-label-lg uppercase disabled:opacity-50"
        >
          Save as resting
        </button>
        <button
          type="button"
          onClick={() => save("READY")}
          disabled={saveState.loading}
          className="cursor-pointer bg-ink px-5 py-3.5 text-10 font-semibold tracking-label-lg uppercase text-paper hover:bg-brass disabled:opacity-50"
        >
          Save as ready
        </button>
      </div>

      {runSheetOpen ? (
        <RunSheetView
          // Built from the resolved plan, so a roast with no plan still gets a
          // sheet off its lot's defaults — and the header says which it is.
          sheet={buildRunSheet({
            plan,
            lotName: roast.greenLot.name,
            batch: roast.batch,
            reference: roast.plan?.referenceRoast
              ? {
                  batch: roast.plan.referenceRoast.batch,
                  lotName: roast.plan.referenceRoast.greenLot.name,
                  turningPointSeconds:
                    roast.plan.referenceRoast.turningPointSeconds,
                  dryEndSeconds: roast.plan.referenceRoast.dryEndSeconds,
                  firstCrackSeconds:
                    roast.plan.referenceRoast.firstCrackSeconds,
                  dropSeconds: roast.plan.referenceRoast.dropSeconds,
                  chargeTempC: roast.plan.referenceRoast.chargeTempC,
                  firstCrackTempC: roast.plan.referenceRoast.firstCrackTempC,
                  dropTempC: roast.plan.referenceRoast.dropTempC,
                }
              : null,
            lastLoggedBeadTemps:
              roast.firstCrackTempC != null && roast.dropTempC != null
                ? {
                    firstCrackTempC: roast.firstCrackTempC,
                    dropTempC: roast.dropTempC,
                  }
                : null,
          })}
          onDismiss={() => setRunSheetOpen(false)}
        />
      ) : null}
    </Modal>
  );
}
