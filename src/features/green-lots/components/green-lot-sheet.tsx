import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@apollo/client/react";
import {
  CreateGreenLotMutation,
  GreenLotDetailQuery,
  GreenLotListQuery,
  UpdateGreenLotMutation,
} from "../graphql/green-lots.graphql";
import {
  greenLotFormSchema,
  type GreenLotFormValues,
} from "../schemas/green-lot-form";
import { Modal, ModalHeader } from "../../../shared/ui/modal";
import { RouteNotFound, RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { onSaved } from "../../../shared/lib/on-saved";
import { Tip } from "../../../shared/ui/tip";
import {
  CONFIDENCES,
  CONFIDENCE_LABEL,
  HEAT_TOLERANCES,
  HEAT_TOLERANCE_META,
  HEAT_TOLERANCE_TIP,
  type ConfidenceValue,
  type HeatToleranceValue,
} from "../../../entities/green-lot/heat-tolerance";

/**
 * The green lot sheet, ported from the design. Doubles as create and edit —
 * they are the same eleven fields, and two near-identical forms drift.
 */
export function GreenLotSheet({
  lotId,
  onDismiss,
}: {
  lotId?: string;
  onDismiss: () => void;
}) {
  const navigate = useNavigate();
  const detail = useQuery(GreenLotDetailQuery, {
    variables: { id: lotId ?? "" },
    skip: !lotId,
  });

  const [createLot, createState] = useMutation(CreateGreenLotMutation, {
    update(cache, { data }) {
      const created = data?.createGreenLot.greenLot;
      if (!created) return;
      // A new lot belongs in every sort of the list, and the server decides
      // where. Evicting is honest; guessing the position is not.
      cache.evict({ id: "ROOT_QUERY", fieldName: "greenLots" });
      cache.gc();
    },
    refetchQueries: [{ query: GreenLotListQuery, variables: { sort: undefined } }],
  });

  const [updateLot, updateState] = useMutation(UpdateGreenLotMutation);

  const lot = detail.data?.greenLot;
  const processes = detail.data?.processVocabulary ?? [];

  const form = useForm<GreenLotFormValues>({
    resolver: zodResolver(greenLotFormSchema),
    values: {
      name: lot?.name ?? "",
      origin: lot?.origin ?? "",
      producer: lot?.producer ?? "",
      variety: lot?.variety ?? "",
      altitude: lot?.altitude ?? "",
      arrivalDate: lot?.arrivalDate ?? "",
      process: lot?.process ?? "",
      density: lot?.densityGramsPerLitre?.toString() ?? "",
      moisture: lot?.moisturePct?.toString() ?? "",
      // A lot with nothing measured still has to answer the question, so the
      // "unsure" pair is the default rather than an empty state.
      heatTolerance: lot?.heatTolerance ?? "MEDIUM",
      toleranceConfidence: lot?.toleranceConfidence ?? "LOW",
    },
  });

  if (detail.error) {
    return (
      <Modal onDismiss={onDismiss}>
        <AppErrorBoundary error={detail.error} />
      </Modal>
    );
  }

  if (lotId && detail.loading && !lot) {
    return (
      <Modal onDismiss={onDismiss}>
        <RoutePending />
      </Modal>
    );
  }

  if (lotId && !lot) {
    return (
      <Modal onDismiss={onDismiss}>
        <RouteNotFound
          title="No such lot."
          detail={`Nothing is on the books under ${lotId}.`}
        />
      </Modal>
    );
  }

  const saving = createState.loading || updateState.loading;
  const saveError = createState.error ?? updateState.error;

  const submit = form.handleSubmit((raw) => {
    const parsed = greenLotFormSchema.parse(raw);
    const input = {
      name: parsed.name,
      origin: parsed.origin ?? null,
      producer: parsed.producer ?? null,
      variety: parsed.variety ?? null,
      altitude: parsed.altitude ?? null,
      arrivalDate: parsed.arrivalDate ? parsed.arrivalDate : null,
      process: parsed.process ?? null,
      densityGramsPerLitre:
        parsed.density === undefined ? null : Math.round(Number(parsed.density)),
      moisturePct: parsed.moisture === undefined ? null : Number(parsed.moisture),
      heatTolerance: parsed.heatTolerance,
      toleranceConfidence: parsed.toleranceConfidence,
    };

    const run: Promise<unknown> = lot
      ? updateLot({ variables: { id: lot.id, input } })
      : createLot({ variables: { input } });

    onSaved(run, () => onDismiss());
  });

  return (
    <Modal onDismiss={onDismiss} labelledBy="lot-sheet-title">
      <ModalHeader
        eyebrow="Green coffee"
        // The title names the ACT, not the lot. The lot's name is the first
        // field, an edit away from changing, and a heading that echoes an
        // input two lines below it says nothing twice.
        title={lot ? "Edit lot" : "New lot"}
        titleId="lot-sheet-title"
        onDismiss={onDismiss}
        dismissLabel="Close"
      />

      <form onSubmit={submit} className="flex flex-col">
        <div className="grid grid-cols-1 gap-5 rule-b-ink px-6 py-6 sm:grid-cols-2 sm:gap-x-7 sm:px-8">
          <Field
            label="Lot name"
            placeholder="Kenya Kiambu AA"
            large
            error={form.formState.errors.name?.message}
            {...form.register("name")}
          />
          <Field
            label="Origin"
            placeholder="Kiambu, Kenya"
            {...form.register("origin")}
          />
          <Field
            label="Producer / washing station"
            placeholder="Karatina Factory"
            {...form.register("producer")}
          />
          <Field
            label="Variety"
            placeholder="SL28 · SL34"
            {...form.register("variety")}
          />
          <Field
            label="Altitude"
            placeholder="1750 masl"
            {...form.register("altitude")}
          />
          <Field
            label="Arrival date"
            type="date"
            mono
            error={form.formState.errors.arrivalDate?.message}
            {...form.register("arrivalDate")}
          />
          <Field
            label="Density"
            unit="g/L"
            placeholder="842"
            mono
            error={form.formState.errors.density?.message}
            {...form.register("density")}
          />
          <Field
            label="Moisture"
            unit="%"
            placeholder="10.4"
            mono
            error={form.formState.errors.moisture?.message}
            {...form.register("moisture")}
          />
        </div>

        <ToleranceField
          tolerance={form.watch("heatTolerance")}
          confidence={form.watch("toleranceConfidence")}
          onTolerance={(value) =>
            form.setValue("heatTolerance", value, { shouldDirty: true })
          }
          onConfidence={(value) =>
            form.setValue("toleranceConfidence", value, { shouldDirty: true })
          }
        />

        <ProcessField
          value={form.watch("process") ?? ""}
          vocabulary={processes.map((option) => option.label)}
          onPick={(process) =>
            form.setValue("process", process, { shouldDirty: true })
          }
        />

        {saveError ? (
          <p className="px-6 py-3 font-mono text-12 text-status-resting sm:px-8">
            {saveError.message}
          </p>
        ) : null}

        {/* Hint first, actions right — one row on a desktop sheet. The actions
            are wrapped so that when the hint takes the full width on a phone
            the buttons drop together and stay on one line, rather than each
            wrapping onto its own. */}
        <div className="flex flex-col gap-3.5 rule-t-heavy px-6 pt-4.5 pb-5 sm:flex-row sm:items-center sm:gap-2.5 sm:px-8">
          <span className="font-mono text-11 text-muted sm:mr-auto">
            {lot
              ? "Renaming updates every roast logged under this lot."
              : "Weights and stock come later — this is the reference record."}
          </span>

          <div className="flex flex-wrap justify-end gap-2.5">
            {lot ? (
              <button
                type="button"
                onClick={() => {
                  onDismiss();
                  void navigate({ to: "/roasts", search: { q: lot.name } });
                }}
                className="h-12 cursor-pointer rule-soft bg-transparent px-5.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-muted hover:border-ink hover:text-ink"
              >
                See its roasts →
              </button>
            ) : null}

            <button
              type="button"
              onClick={onDismiss}
              className="h-12 cursor-pointer rule-ink bg-transparent px-5.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || form.watch("name").trim() === ""}
              className="h-12 cursor-pointer bg-ink px-6 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-paper hover:bg-brass disabled:opacity-40"
            >
              {saving ? "Saving…" : lot ? "Save changes" : "Save lot"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Process as chips with a type-to-find box, not a `<datalist>`.
 *
 * A datalist looks right and behaves badly: the suggestions are invisible until
 * you type, browsers disagree about whether they filter or prefix-match, and
 * there is no signal at all that the word you just typed is a NEW process
 * rather than one you already use. The design's answer is to show the whole
 * vocabulary as chips, let typing narrow it, and put an explicit `Create "X"`
 * next to the box — so inventing a process is a decision you take rather than
 * a typo you get away with.
 */
function ProcessField({
  value,
  vocabulary,
  onPick,
}: {
  value: string;
  vocabulary: string[];
  onPick: (process: string) => void;
}) {
  const [query, setQuery] = useState("");
  // Processes invented in this session, plus whatever the lot already had:
  // both belong in the chip row even though the server has not been told yet.
  const [created, setCreated] = useState<string[]>([]);

  const known = [...new Set([...vocabulary, ...created, value].filter(Boolean))];
  const trimmed = query.trim();
  const lowered = trimmed.toLowerCase();

  const matches = (
    trimmed
      ? known.filter((process) => process.toLowerCase().includes(lowered))
      : known
  )
    .slice()
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

  const exact = known.some((process) => process.toLowerCase() === lowered);
  const canCreate = trimmed !== "" && !exact;

  const pick = (process: string) => {
    onPick(process);
    setQuery("");
  };

  const create = () => {
    if (!canCreate) return;
    const process = trimmed.replace(/\s+/g, " ");
    setCreated((current) => [...new Set([...current, process])]);
    pick(process);
  };

  return (
    <div className="flex flex-col gap-3 rule-b-ink px-6 py-5.5 sm:px-8">
      <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
        Processing — type to find, enter to add
      </span>

      <div className="flex items-stretch gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            // Enter inside a form submits it. Here it means "take the process
            // I just typed", which is a different act entirely.
            event.preventDefault();
            if (!trimmed) return;
            const hit =
              known.find((process) => process.toLowerCase() === lowered) ??
              matches[0];
            if (hit) pick(hit);
            else create();
          }}
          placeholder="Search or type a new process…"
          aria-label="Search or type a new process"
          className="min-w-0 flex-1 rule-ink bg-white px-3 py-2.5 text-14 outline-none"
        />
        {canCreate ? (
          <button
            type="button"
            onClick={create}
            className="cursor-pointer rule-ink bg-signal px-4 py-2.5 text-10 font-semibold tracking-label-md whitespace-nowrap uppercase"
          >
            {`Create "${trimmed}"`}
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {matches.map((process) => (
          <button
            key={process}
            type="button"
            onClick={() => pick(process)}
            aria-pressed={value === process}
            className={`cursor-pointer rule-ink px-3.75 py-2.25 text-10 font-semibold tracking-label-lg whitespace-nowrap uppercase ${
              value === process ? "bg-ink text-paper" : "bg-transparent"
            }`}
          >
            {process}
          </button>
        ))}
      </div>
    </div>
  );
}

const Field = ({
  label,
  unit,
  error,
  large = false,
  mono = false,
  ref,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  /** Faint suffix on the label — "g/L", "%". The design keeps it out of the box. */
  unit?: string;
  error?: string;
  large?: boolean;
  mono?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
      {label}
      {unit ? <span className="ml-1.5 text-faint">{unit}</span> : null}
    </span>
    <input
      ref={ref}
      {...input}
      className={`w-full rule-b-ink bg-transparent py-2 outline-none ${
        large ? "text-20 font-semibold" : mono ? "font-mono text-15" : "text-17"
      }`}
    />
    {error ? (
      <span className="font-mono text-11 text-status-resting">{error}</span>
    ) : null}
  </label>
);


/**
 * Heat tolerance and confidence, side by side on one rule-separated row.
 *
 * The tolerance chips carry their charge consequence in the label ("High ·
 * 213°C") because the temperature is the whole reason the choice matters —
 * a bare High/Medium/Low would make it look like a taste preference.
 *
 * The two controls are styled differently on purpose, and that asymmetry is
 * the design's: tolerance is a 2px brass-on-white selection because it drives
 * the plan, confidence is a plain ink chip because it only qualifies it.
 */
function ToleranceField({
  tolerance,
  confidence,
  onTolerance,
  onConfidence,
}: {
  tolerance: HeatToleranceValue;
  confidence: ConfidenceValue;
  onTolerance: (value: HeatToleranceValue) => void;
  onConfidence: (value: ConfidenceValue) => void;
}) {
  return (
    <div className="grid grid-cols-1 items-end gap-6 rule-b-ink px-6 py-5 sm:grid-cols-[1fr_auto] sm:px-8">
      <div className="flex flex-col gap-3">
        <span className="flex items-center gap-2 text-9 font-semibold tracking-caps-md uppercase text-muted">
          Heat tolerance
          <Tip text={HEAT_TOLERANCE_TIP} label="About heat tolerance" />
        </span>
        <div className="flex flex-wrap gap-2">
          {HEAT_TOLERANCES.map((value) => {
            const on = tolerance === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                onClick={() => onTolerance(value)}
                className={[
                  "border-2 px-4 py-2.5 text-10 font-semibold tracking-label-md uppercase whitespace-nowrap",
                  on
                    ? "border-brass bg-white text-brass"
                    : "border-hair bg-transparent text-dim",
                ].join(" ")}
              >
                {HEAT_TOLERANCE_META[value].chip}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Confidence
        </span>
        <div className="flex gap-2">
          {CONFIDENCES.map((value) => {
            const on = confidence === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                onClick={() => onConfidence(value)}
                className={[
                  "border border-ink px-4 py-2.5 text-10 font-semibold tracking-label-md uppercase",
                  on ? "bg-ink text-paper" : "bg-transparent text-ink",
                ].join(" ")}
              >
                {CONFIDENCE_LABEL[value]}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
