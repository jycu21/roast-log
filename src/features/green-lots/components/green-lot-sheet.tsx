import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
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
      remainingGrams: lot?.remainingGrams ?? "",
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
      remainingGrams:
        parsed.remainingGrams === "" || parsed.remainingGrams === undefined
          ? null
          : parsed.remainingGrams,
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
        title={lot?.name ?? "New lot"}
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

          <label className="flex flex-col gap-1.5">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Process
            </span>
            <input
              list="process-vocabulary"
              placeholder="Washed"
              {...form.register("process")}
              className="w-full rule-b-ink bg-transparent py-2 text-17 outline-none"
            />
            <datalist id="process-vocabulary">
              {processes.map((option) => (
                <option key={option.slug} value={option.label} />
              ))}
            </datalist>
          </label>

          <Field
            label="Green on hand (g)"
            placeholder="15000"
            mono
            inputMode="numeric"
            error={form.formState.errors.remainingGrams?.message}
            {...form.register("remainingGrams")}
          />
        </div>

        {saveError ? (
          <p className="px-6 py-3 font-mono text-12 text-status-resting sm:px-8">
            {saveError.message}
          </p>
        ) : null}

        <div className="grid grid-cols-[1fr_1.7fr] gap-3 px-6 py-5 sm:px-8">
          <button
            type="button"
            onClick={onDismiss}
            className="cursor-pointer rule-soft bg-paper py-4 text-10 font-semibold tracking-label-lg uppercase text-slate"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="cursor-pointer bg-ink py-4 text-10 font-semibold tracking-label-lg uppercase text-paper hover:bg-brass disabled:opacity-50"
          >
            {saving ? "Saving…" : lot ? "Save lot" : "Add lot"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const Field = ({
  label,
  error,
  large = false,
  mono = false,
  ref,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  large?: boolean;
  mono?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
      {label}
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
