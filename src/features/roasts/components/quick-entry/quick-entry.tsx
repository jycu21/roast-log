import { useState } from "react";
import { useQuery } from "@apollo/client/react";
import {
  RoastEntryOptionsQuery,
  type LogRoastData,
} from "../../graphql/roasts.graphql";
import { useLogRoast } from "../../hooks/use-log-roast";
import { weightLossPct } from "../../lib/roast-metrics";
import { Modal, ModalHeader } from "../../../../shared/ui/modal";
import { RoutePending } from "../../../../shared/ui/route-states";
import { formatPercent } from "../../../../shared/lib/format";
import { parseGrams } from "../../../../entities/measurement";
import { onSaved } from "../../../../shared/lib/on-saved";

/**
 * Quick entry, ported from the design.
 *
 * The locked decision it implements: a roast is logged with a bean and not much
 * else, mid-roast, from the machine. Everything measurable waits for the
 * details modal. So this form asks for the fewest fields that make a row real.
 *
 * Typing a bean that matches no lot creates the lot too — the server does it
 * and returns the new lot in the payload, so the client never has to guess.
 */
export function QuickEntry({ onDismiss }: { onDismiss: () => void }) {
  const { data, loading } = useQuery(RoastEntryOptionsQuery);
  const [logRoast, { loading: saving, error }] = useLogRoast();

  const [bean, setBean] = useState("");
  const [roasterId, setRoasterId] = useState("");
  const [greenIn, setGreenIn] = useState("");
  const [roastedOut, setRoastedOut] = useState("");
  const [roastDate, setRoastDate] = useState(
    () => new Date().toISOString().slice(0, 10),
  );

  const lots = data?.greenLots ?? [];
  const roasters = (data?.roasters ?? []).filter((roaster) => roaster.active);

  const typed = bean.trim();
  const matched = lots.find(
    (lot) => lot.name.toLowerCase() === typed.toLowerCase(),
  );
  const suggestions = typed
    ? lots
        .filter((lot) => lot.name.toLowerCase().includes(typed.toLowerCase()))
        .slice(0, 5)
    : [];

  // Live weight-loss preview over UNSAVED input — the one thing §6 lets the
  // frontend derive. Once this roast is saved, every display reads the API's
  // own weightLossPct.
  const preview = weightLossPct({
    greenInGrams: parseGrams(greenIn) ?? null,
    roastedOutGrams: parseGrams(roastedOut) ?? null,
  });

  const submit = () => {
    if (!typed) return;
    onSaved(
      logRoast({
      variables: {
        input: {
          greenLotId: matched?.id ?? null,
          newLotName: matched ? null : typed,
          roasterId: roasterId || null,
          roastDate,
          greenInGrams: parseGrams(greenIn) ?? null,
        },
      },
      // The cast is load-bearing and narrow. The codegen client preset strips
      // __typename from result types, but Apollo needs it at runtime to
      // normalise an optimistic write — without it `cache.identify` returns
      // undefined and the update callback silently does nothing. So the object
      // carries __typename and is asserted back to the generated shape.
      optimisticResponse: {
        logRoast: {
          __typename: "LogRoastPayload",
          roast: {
            __typename: "Roast",
            id: `optimistic-${Date.now()}`,
            batch: "··",
            roastDate,
            status: "DRAFT",
            greenLot: {
              __typename: "GreenLot",
              id: matched?.id ?? `optimistic-lot-${typed}`,
              name: matched?.name ?? typed,
              slug: matched?.slug ?? typed.toLowerCase(),
              origin: null,
              process: matched?.process ?? null,
              processSlug: null,
            },
            roaster: roasterId
              ? {
                  __typename: "Roaster",
                  id: roasterId,
                  name:
                    roasters.find((r) => r.id === roasterId)?.name ?? "",
                }
              : null,
            greenInGrams: parseGrams(greenIn) ?? null,
            roastedOutGrams: null,
            firstCrackSeconds: null,
            dropSeconds: null,
            dryEndSeconds: null,
            turningPointSeconds: null,
            turningPointTempC: null,
            chargeTempC: null,
            firstCrackTempC: null,
            dropTempC: null,
            weightLossPct: null,
            developmentSeconds: null,
            totalSeconds: null,
            dtrPct: null,
            curvePhotoUrl: null,
            notes: null,
            tastingNotes: [],
            cupping: null,
          },
          // The lot's remaining weight is NOT predicted here. The server owns
          // it, and guessing would flash a wrong number before correcting
          // itself — see §7.
          greenLot: {
            __typename: "GreenLot",
            id: matched?.id ?? `optimistic-lot-${typed}`,
            remainingGrams: matched?.remainingGrams ?? 0,
            stats: {
              __typename: "GreenLotStats",
              roastCount: 0,
              scoredCount: 0,
              averageScore: null,
              bestScore: null,
              bestBatch: null,
              spread: null,
              lastRoastedAt: null,
            },
          },
          roaster: null,
          removedWorkItemId: null,
          createdWorkItem: null,
        },
        } as LogRoastData,
      }),
      () => onDismiss(),
    );
  };

  return (
    <Modal onDismiss={onDismiss} labelledBy="quick-entry-title">
      <ModalHeader
        eyebrow="Quick entry"
        title="Log roast"
        titleId="quick-entry-title"
        onDismiss={onDismiss}
        dismissLabel="Close"
      />

      {loading && !data ? <RoutePending /> : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col"
      >
        <label className="flex flex-col gap-2 rule-b-hair px-6 py-5 sm:px-8">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Bean / lot
          </span>
          <input
            value={bean}
            onChange={(event) => setBean(event.target.value)}
            placeholder="Kenya Kiambu AA"
            autoFocus
            className="w-full rule-b-ink bg-transparent py-2 text-20 font-semibold outline-none"
          />
          {typed && !matched ? (
            <span className="font-mono text-11 text-brass">
              New lot — “{typed}” will be created with this roast.
            </span>
          ) : null}
          {suggestions.length > 0 && !matched ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {suggestions.map((lot) => (
                <button
                  key={lot.id}
                  type="button"
                  onClick={() => setBean(lot.name)}
                  className="cursor-pointer rule-soft px-2.5 py-1 font-mono text-11 hover:border-ink"
                >
                  {lot.name}
                </button>
              ))}
            </div>
          ) : null}
        </label>

        <div className="grid grid-cols-1 gap-5 rule-b-hair px-6 py-5 sm:grid-cols-3 sm:px-8">
          <label className="flex flex-col gap-2">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Roasted on
            </span>
            <input
              type="date"
              value={roastDate}
              onChange={(event) => setRoastDate(event.target.value)}
              className="w-full rule-b-soft bg-transparent py-2 font-mono text-13 outline-none focus:border-ink"
            />
          </label>

          <label className="flex flex-col gap-2">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Roaster
            </span>
            <select
              value={roasterId}
              onChange={(event) => setRoasterId(event.target.value)}
              className="w-full rule-b-soft bg-transparent py-2 text-13 outline-none focus:border-ink"
            >
              <option value="">—</option>
              {roasters.map((roaster) => (
                <option key={roaster.id} value={roaster.id}>
                  {roaster.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Green in
            </span>
            <input
              value={greenIn}
              onChange={(event) => setGreenIn(event.target.value)}
              placeholder="600"
              inputMode="numeric"
              className="w-full rule-b-soft bg-transparent py-2 font-mono text-13 outline-none focus:border-ink"
            />
          </label>
        </div>

        {/* Optional, and only here for the live preview: entering both weights
            now shows the loss immediately. Neither is required to log. */}
        <div className="grid grid-cols-2 items-end gap-5 rule-b-ink bg-surface px-6 py-5 sm:px-8">
          <label className="flex flex-col gap-2">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Roasted out (optional)
            </span>
            <input
              value={roastedOut}
              onChange={(event) => setRoastedOut(event.target.value)}
              placeholder="512"
              inputMode="numeric"
              className="w-full rule-b-soft bg-transparent py-2 font-mono text-13 outline-none focus:border-ink"
            />
          </label>
          <span className="flex flex-col gap-1 text-right">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Weight loss
            </span>
            <span className="font-mono text-22">
              {preview === undefined ? "—" : formatPercent(preview)}
            </span>
          </span>
        </div>

        {error ? (
          <p className="px-6 py-3 font-mono text-12 text-status-resting sm:px-8">
            {error.message}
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
            disabled={saving || !typed}
            className="cursor-pointer bg-ink py-4 text-10 font-semibold tracking-label-lg uppercase text-paper hover:bg-brass disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save draft"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
