import type { AdvisorCard as AdvisorCardModel } from "../../lib/advisor";

/**
 * The advisor card — one change, on an inset panel.
 *
 * The only panel on roast details with its own ground (`surface`), which is how
 * the design separates a SUGGESTION from the measurements above it. Everything
 * else on the page is something that happened; this is the one thing that is
 * an opinion, and it is drawn to look like one.
 *
 * The footer carries the rule id and "Rules-based, not a prediction" on every
 * render, settled or not. That is not a disclaimer we added — it is in the
 * design, and it is the reason the card can be trusted at a glance.
 *
 * Accept and Dismiss appear only while pending. Accepting is load-bearing: it
 * is what makes the next roast of this lot ask Better / Same / Worse.
 */
export function AdvisorPanel({
  advisor,
  onAccept,
  onDismiss,
  busy = false,
}: {
  advisor: AdvisorCardModel;
  onAccept: () => void;
  onDismiss: () => void;
  busy?: boolean;
}) {
  return (
    <section
      aria-label={advisor.header}
      className="flex flex-col rule-t-heavy bg-surface"
    >
      <div className="grid grid-cols-[1fr_auto] items-baseline gap-4 px-6 pt-5 pb-2.5 sm:px-8">
        <span className="text-11 font-semibold tracking-caps-lg uppercase">
          {advisor.header}
        </span>
        <span
          className={`border px-2.5 py-1.25 text-9 font-semibold tracking-label-md uppercase whitespace-nowrap ${
            advisor.tagToneClass === "text-flag"
              ? "border-flag text-flag"
              : "border-ink text-ink"
          }`}
        >
          {advisor.tag}
        </span>
      </div>

      <p className="max-w-160 px-6 pb-4 text-19 leading-snug font-medium tracking-tight text-pretty sm:px-8">
        {advisor.text}
      </p>

      <div className="grid grid-cols-[1fr_auto] items-center gap-4 px-6 pb-5 sm:px-8">
        <span className="font-mono text-11 text-muted">{advisor.footer}</span>
        {advisor.pending ? (
          <span className="flex gap-2.5">
            <button
              type="button"
              onClick={onDismiss}
              disabled={busy}
              className="cursor-pointer rule-ink bg-transparent px-5 py-3 text-10 font-semibold tracking-label-lg uppercase disabled:opacity-50"
            >
              Dismiss
            </button>
            <button
              type="button"
              onClick={onAccept}
              disabled={busy}
              className="cursor-pointer bg-ink px-5 py-3 text-10 font-semibold tracking-label-lg uppercase text-paper disabled:opacity-50"
            >
              Accept
            </button>
          </span>
        ) : (
          <span
            className={`text-10 font-semibold tracking-label-lg uppercase ${advisor.stateToneClass ?? ""}`}
          >
            {advisor.stateLabel}
          </span>
        )}
      </div>
    </section>
  );
}
