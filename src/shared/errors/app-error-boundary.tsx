import { CombinedGraphQLErrors } from "@apollo/client";

/**
 * The last line of defence. Route-level failures should be handled by the route
 * that knows what failed; this is what renders when nothing did.
 *
 * It states what broke and offers a reload — it does not retry silently, which
 * would turn a hard failure into an invisible one.
 */
export function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error;
  reset?: () => void;
}) {
  const detail = CombinedGraphQLErrors.is(error)
    ? error.errors.map((e) => e.message).join(" · ")
    : error.message;

  return (
    <div className="flex min-h-[60vh] flex-col items-start justify-center gap-5 px-6 py-16 sm:px-10">
      <span className="text-11 font-semibold tracking-caps-xl uppercase text-brass">
        Something broke
      </span>
      <h1 className="max-w-[18ch] text-30 leading-[0.95] font-bold tracking-title text-balance sm:text-40">
        This page could not load.
      </h1>
      <p className="max-w-[52ch] font-mono text-13 leading-relaxed text-muted">
        {detail || "No further detail was reported."}
      </p>
      <div className="flex gap-3 pt-2">
        {reset ? (
          <button
            type="button"
            onClick={reset}
            className="cursor-pointer bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brass"
          >
            Try again
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="cursor-pointer rule-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase hover:bg-signal"
        >
          Reload
        </button>
      </div>
    </div>
  );
}
