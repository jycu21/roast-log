import { Link } from "@tanstack/react-router";
import type { DeferredWorkItem } from "../../../shared/api/contracts";
import {
  sortWorkItems,
  workItemState,
  WORK_ITEM_LABEL,
} from "../../../entities/roast/work-items";

/**
 * Deferred work — the things that genuinely happen later.
 *
 * ANSWERS "WHAT CAN I MEANINGFULLY DO NOW?", not "what fields are empty". The
 * second list grows without bound, never empties, and stops being read.
 *
 * Three states, and the middle one is why this exists: a task planned for four
 * days after the drop is VISIBLE — so nothing is a surprise — without being
 * dressed as something to do this minute. The date is the server's
 * `actionableAt`; no rest duration is invented here.
 */
export function DeferredWork({ items }: { items: readonly DeferredWorkItem[] }) {
  const now = Date.now();
  const open = sortWorkItems(
    items.filter((item) => item.status === "PENDING"),
    now,
  );
  const done = items.filter((item) => item.status !== "PENDING");

  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="deferred-work"
      className="flex flex-col gap-3 rule-t-heavy px-6 pt-6 pb-7.5 sm:px-10"
    >
      <h2
        id="deferred-work"
        className="text-10 font-semibold tracking-caps-lg uppercase text-muted"
      >
        Later
      </h2>

      {open.map((item) => {
        const state = workItemState(item, now);
        const actionable = state.kind === "ACTIONABLE";
        return (
          <Row
            key={item.id}
            item={item}
            label={state.label}
            // Brass for what can be done now; dim for what cannot yet. A future
            // task must not read as urgent.
            tone={actionable ? "text-brass" : "text-dim"}
            muted={!actionable}
          />
        );
      })}

      {done.map((item) => (
        <Row
          key={item.id}
          item={item}
          label={workItemState(item, now).label}
          tone="text-dim"
          muted
        />
      ))}
    </section>
  );
}

function Row({
  item,
  label,
  tone,
  muted,
}: {
  item: DeferredWorkItem;
  label: string;
  tone: string;
  muted: boolean;
}) {
  const body = (
    <>
      <span className="flex flex-col gap-0.5">
        <span
          className={`text-14 font-semibold ${muted ? "text-muted" : ""}`}
        >
          {WORK_ITEM_LABEL[item.kind]}
        </span>
        {item.note ? (
          <span className="text-11 text-muted">{item.note}</span>
        ) : null}
      </span>
      <span className={`shrink-0 text-9 tracking-label uppercase ${tone}`}>
        {label}
      </span>
    </>
  );

  const className =
    "grid grid-cols-[1fr_auto] items-baseline gap-2.5 rule-b-hair py-2.25";

  return item.roastId ? (
    <Link
      to="/roasts/$roastId"
      params={{ roastId: item.roastId }}
      className={`${className} hover:bg-surface`}
      data-work-state={label}
    >
      {body}
    </Link>
  ) : (
    <div className={className} data-work-state={label}>
      {body}
    </div>
  );
}
