import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@apollo/client/react";
import {
  CuppingSheetQuery,
  RecordCuppingMutation,
} from "../graphql/cupping.graphql";
import {
  ATTRIBUTE_STEP,
  CUP_ATTRIBUTES,
  CUP_ATTRIBUTE_LABELS,
  bumpAttribute,
  cupTotal,
  judgedTotal,
  newCupValues,
  type CupValues,
} from "../lib/sca-score";
import { Modal, ModalHeader } from "../../../shared/ui/modal";
import { RouteNotFound, RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { formatDayMonth, formatScore } from "../../../shared/lib/format";
import { onSaved } from "../../../shared/lib/on-saved";
import { OutcomePicker } from "./outcome-picker";
import type { OutcomeSelection } from "../lib/outcome-selection";

/**
 * The SCA cupping sheet, ported from the design.
 *
 * The running total is computed locally because it is UNSAVED input — the same
 * exemption §6 grants roast-metrics. The moment the sheet is recorded, the
 * server's `cupping.total` is what every other surface displays.
 */
export function CuppingSheet({
  roastId,
  onDismiss,
}: {
  roastId: string;
  onDismiss: () => void;
}) {
  const { data, loading, error } = useQuery(CuppingSheetQuery, {
    variables: { roastId },
  });
  const [recordCupping, saveState] = useMutation(RecordCuppingMutation);

  const saved = data?.roast?.cupping;
  const savedValues = useMemo<CupValues | null>(() => {
    if (!saved) return null;
    const values = {} as CupValues;
    for (const attribute of CUP_ATTRIBUTES) values[attribute] = saved[attribute];
    return values;
  }, [saved]);

  const [draft, setDraft] = useState<CupValues | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [tags, setTags] = useState<string[] | null>(null);
  const [tagQuery, setTagQuery] = useState("");
  const [outcomeDraft, setOutcomeDraft] = useState<OutcomeSelection | null>(
    null,
  );

  if (error) {
    return (
      <Modal onDismiss={onDismiss}>
        <AppErrorBoundary error={error} />
      </Modal>
    );
  }

  if (loading && !data) {
    return (
      <Modal onDismiss={onDismiss}>
        <RoutePending />
      </Modal>
    );
  }

  const roast = data?.roast;
  if (!roast) {
    return (
      <Modal onDismiss={onDismiss}>
        <RouteNotFound title="No such roast." />
      </Modal>
    );
  }

  // Server value until the user touches something, local draft after — so a
  // sheet reopened after saving shows what was recorded, not a fresh 5.00.
  const values = draft ?? savedValues ?? newCupValues();
  const currentNotes = notes ?? roast.notes ?? "";
  const currentTags = tags ?? roast.tastingNotes;
  // A re-opened sheet shows what was saved; a fresh one starts empty.
  const outcome: OutcomeSelection = outcomeDraft ?? {
    primary: saved?.primaryOutcome ?? null,
    secondary: saved?.secondaryOutcome ?? null,
    versusPrevious: saved?.versusPrevious ?? null,
  };

  const vocabulary = data.tastingNoteVocabulary;
  const query = tagQuery.trim();
  const matches = (
    query
      ? vocabulary.filter((note) =>
          note.toLowerCase().includes(query.toLowerCase()),
        )
      : vocabulary
  ).toSorted((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  const exact = vocabulary.some(
    (note) => note.toLowerCase() === query.toLowerCase(),
  );

  const bump = (attribute: keyof CupValues, delta: number) =>
    setDraft({ ...values, [attribute]: bumpAttribute(values[attribute], delta) });

  const toggleTag = (tag: string) =>
    setTags(
      currentTags.includes(tag)
        ? currentTags.filter((t) => t !== tag)
        : [...currentTags, tag],
    );

  const save = () => {
    // The button is disabled without a primary, but the guard is here too: the
    // schema rejects the mutation and an unhandled rejection would crash the
    // test run (see shared/lib/on-saved).
    if (!outcome.primary) return;
    onSaved(
      recordCupping({
        variables: {
          input: {
            roastId: roast.id,
            score: values,
            notes: currentNotes,
            tastingNotes: currentTags,
            primaryOutcome: outcome.primary,
            secondaryOutcome: outcome.secondary,
            versusPrevious: outcome.versusPrevious,
          },
        },
      }),
      () => onDismiss(),
    );
  };

  return (
    <Modal onDismiss={onDismiss} labelledBy="cupping-title">
      <ModalHeader
        eyebrow={`Batch ${roast.batch} · ${formatDayMonth(roast.roastDate)}`}
        title={roast.greenLot.name}
        titleId="cupping-title"
        onDismiss={onDismiss}
        dismissLabel="Close"
      />

      <div className="flex items-center justify-between gap-4 rule-b-ink bg-signal px-6 py-5 sm:px-8">
        <div className="flex flex-col gap-1.5">
          <span className="text-9 font-semibold tracking-caps-lg uppercase text-signal-ink">
            SCA 100-pt · running total
          </span>
          <span className="font-mono text-11 text-signal-ink">
            {judgedTotal(values).toFixed(2)} judged + 30 uniformity / clean cup /
            sweetness
          </span>
        </div>
        <span className="font-mono text-40 font-semibold">
          {formatScore(cupTotal(values))}
        </span>
      </div>

      <div className="flex flex-col rule-b-ink">
        {CUP_ATTRIBUTES.map((attribute) => {
          const value = values[attribute];
          return (
            <div
              key={attribute}
              className="grid grid-cols-[1fr_auto] items-center gap-4 rule-b-hair px-6 py-3 sm:px-8"
            >
              <div className="flex flex-col gap-1.5">
                <span className="text-11 font-semibold tracking-label uppercase">
                  {CUP_ATTRIBUTE_LABELS[attribute]}
                </span>
                <span className="h-1.5 w-full bg-track">
                  <span
                    className="block h-full bg-ink"
                    style={{ width: `${(value / 10) * 100}%` }}
                  />
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={`Decrease ${CUP_ATTRIBUTE_LABELS[attribute]}`}
                  onClick={() => bump(attribute, -ATTRIBUTE_STEP)}
                  className="h-9 w-9 cursor-pointer rule-ink text-16 leading-none hover:bg-signal"
                >
                  −
                </button>
                <span className="w-14 text-center font-mono text-17 font-semibold">
                  {value.toFixed(2)}
                </span>
                <button
                  type="button"
                  aria-label={`Increase ${CUP_ATTRIBUTE_LABELS[attribute]}`}
                  onClick={() => bump(attribute, ATTRIBUTE_STEP)}
                  className="h-9 w-9 cursor-pointer rule-ink text-16 leading-none hover:bg-signal"
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 rule-b-ink px-6 py-5 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Tasting notes
        </span>
        <input
          value={tagQuery}
          onChange={(event) => setTagQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (!query) return;
            const hit =
              vocabulary.find(
                (note) => note.toLowerCase() === query.toLowerCase(),
              ) ?? matches[0];
            toggleTag(hit ?? query.replace(/\s+/g, " "));
            setTagQuery("");
          }}
          placeholder="Type to find or create…"
          aria-label="Find a tasting note"
          className="w-full rule-b-ink bg-transparent py-2 text-15 outline-none"
        />
        <div className="flex max-h-[168px] flex-wrap gap-2 overflow-y-auto">
          {matches.map((note) => {
            const on = currentTags.includes(note);
            return (
              <button
                key={note}
                type="button"
                onClick={() => toggleTag(note)}
                className={`cursor-pointer px-2.5 py-1.5 font-mono text-11 ${
                  on ? "rule-ink bg-signal" : "rule-soft bg-transparent"
                }`}
              >
                {note}
              </button>
            );
          })}
          {query && !exact ? (
            <button
              type="button"
              onClick={() => {
                toggleTag(query.replace(/\s+/g, " "));
                setTagQuery("");
              }}
              className="cursor-pointer rule-dashed-ink px-2.5 py-1.5 font-mono text-11"
            >
              Create “{query}”
            </button>
          ) : null}
        </div>
      </div>

      <label className="flex flex-col gap-2 rule-b-ink px-6 py-5 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Notes
        </span>
        <textarea
          value={currentNotes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          placeholder="What did it taste like?"
          className="w-full resize-y rule-soft bg-white p-3 text-14 outline-none focus:border-ink"
        />
      </label>

      {saveState.error ? (
        <p className="px-6 py-3 font-mono text-12 text-status-resting sm:px-8">
          {saveState.error.message}
        </p>
      ) : null}

      <OutcomePicker
        selection={outcome}
        onChange={setOutcomeDraft}
        previousBatch={null}
      />

      {/* Not sticky. The scroll container is the overlay, not this panel, so
          `sticky bottom-0` pins the bar to the viewport and lifts it into the
          middle of the sheet — above the fields it is meant to sit under. */}
      <div className="grid grid-cols-[1fr_1.7fr] gap-3 rule-t-heavy bg-paper px-6 py-5 sm:px-8">
        <button
          type="button"
          onClick={onDismiss}
          className="cursor-pointer rule-soft bg-paper py-4 text-10 font-semibold tracking-label-lg uppercase text-slate"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saveState.loading || !outcome.primary}
          className="cursor-pointer bg-ink py-4 text-10 font-semibold tracking-label-lg uppercase text-paper hover:bg-brass disabled:opacity-50"
        >
          {saveState.loading ? "Saving…" : "Save cupping"}
        </button>
      </div>
    </Modal>
  );
}
