import { useEffect, useMemo, useState } from "react";
import { api } from "../../../shared/api/client";
import { useRoastDetail } from "../hooks/use-cupping-api";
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
import { OutcomePicker } from "./outcome-picker";
import type { OutcomeSelection } from "../lib/outcome-selection";

/**
 * The SCA cupping sheet, ported from the design.
 *
 * The running total is computed locally because it is UNSAVED input — the same
 * exemption §6 grants roast-metrics. The moment the sheet is recorded, the
 * server's `cupping.total` is what every other surface displays.
 *
 * IT IS THE ONE PLACE A TASTING IS WRITTEN. Saving records the score, what the
 * cup tasted of, and — only when the operator ticks them — that the roast is
 * worth repeating and is the reference for this coffee. Those last two are what
 * the next same-lot plan is built from, which is why they are checkboxes a
 * person clicks and not a reading of the score.
 */
export function CuppingSheet({
  roastId,
  onDismiss,
}: {
  roastId: string;
  onDismiss: () => void;
}) {
  const { data: roast, loading, error, reload } = useRoastDetail(roastId);
  const [vocabulary, setVocabulary] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<Error | null>(null);

  useEffect(() => {
    let current = true;
    void api
      .tastingNotes()
      .then((notes) => {
        if (current) setVocabulary(notes);
      })
      .catch(() => {
        if (current) setVocabulary([]);
      });
    return () => {
      current = false;
    };
  }, []);

  const saved = roast?.cupping ?? null;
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
  /**
   * The two explicit decisions, both starting from what is already recorded.
   *
   * Untouched means unchanged: a sheet reopened to fix a typo in the notes does
   * not re-approve anything, and does not quietly move the reference.
   */
  const [approvedDraft, setApprovedDraft] = useState<boolean | null>(null);
  const [referenceDraft, setReferenceDraft] = useState<boolean | null>(null);

  if (error) {
    return (
      <Modal onDismiss={onDismiss}>
        <AppErrorBoundary error={error} />
      </Modal>
    );
  }

  if (loading && !roast) {
    return (
      <Modal onDismiss={onDismiss}>
        <RoutePending />
      </Modal>
    );
  }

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

  // What is already recorded, until the operator says otherwise.
  const approved = approvedDraft ?? roast.cuppingVerdict === "APPROVED";
  const isReference = referenceDraft ?? roast.isReference;
  const decided = approvedDraft !== null || referenceDraft !== null;

  const save = () => {
    // The button is disabled without a primary, but the guard is here too: the
    // contract rejects the request and an unhandled rejection would crash the
    // test run.
    if (!outcome.primary || saving) return;
    setSaving(true);
    setSaveError(null);
    void api
      .recordCupping(roast.id, {
        score: values,
        notes: currentNotes,
        tastingNotes: currentTags,
        primaryOutcome: outcome.primary,
        secondaryOutcome: outcome.secondary,
        versusPrevious: outcome.versusPrevious,
        /**
         * Sent only when somebody decided something on this visit.
         *
         * Omitted, the roast's approval and reference state is left exactly as
         * it was — recording a tasting is not a judgement about whether the
         * roast is worth repeating, and it is certainly not a decision about
         * what every future plan of this coffee copies.
         */
        ...(decided
          ? {
              approval: {
                cuppingVerdict: approved ? ("APPROVED" as const) : ("REJECTED" as const),
                // Rejecting a roast cannot leave it as the reference.
                isReference: approved && isReference,
              },
            }
          : {}),
      })
      .then(() => {
        void reload();
        onDismiss();
      })
      .catch((reason: unknown) =>
        setSaveError(
          reason instanceof Error ? reason : new Error("The cupping could not be saved."),
        ),
      )
      .finally(() => setSaving(false));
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

      {saveError ? (
        <p role="alert" className="px-6 py-3 font-mono text-12 text-status-resting sm:px-8">
          {saveError.message}
        </p>
      ) : null}

      <OutcomePicker
        selection={outcome}
        onChange={setOutcomeDraft}
        previousBatch={null}
      />

      {/* The two decisions the PLANNER reads. Deliberately plain checkboxes at
          the foot of the sheet: they are choices a person makes about the
          roast, not conclusions drawn from the cup above them. */}
      <div className="flex flex-col gap-3 rule-b-ink px-6 py-5 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          What this means for the next roast
        </span>
        <label className="flex cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={approved}
            onChange={(event) => setApprovedDraft(event.target.checked)}
            className="size-3.5 accent-ink"
          />
          <span className="text-13">Worth repeating</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={approved && isReference}
            disabled={!approved}
            onChange={(event) => setReferenceDraft(event.target.checked)}
            className="size-3.5 accent-ink disabled:opacity-40"
          />
          <span className={`text-13 ${approved ? "" : "text-dim"}`}>
            Use as the reference for this coffee
          </span>
        </label>
        <p className="text-10 text-muted">
          Only what you tick. A score does not approve a roast, and an approved
          roast does not become the reference on its own.
        </p>
      </div>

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
          disabled={saving || !outcome.primary}
          className="cursor-pointer bg-ink py-4 text-10 font-semibold tracking-label-lg uppercase text-paper hover:bg-brass disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save cupping"}
        </button>
      </div>
    </Modal>
  );
}
