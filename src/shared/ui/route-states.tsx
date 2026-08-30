/**
 * Pending and not-found states. Shared because every tab needs both and they
 * must look identical — a bespoke spinner per route is exactly the kind of
 * drift the Swiss grid punishes.
 */
import { Link } from "@tanstack/react-router";

export function RoutePending() {
  return (
    <div className="flex min-h-[40vh] items-center px-10 py-16">
      <span className="animate-pulse font-mono text-12 tracking-label uppercase text-dim">
        Loading…
      </span>
    </div>
  );
}

export function RouteNotFound({
  title = "Not found",
  detail,
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <div className="flex min-h-[50vh] flex-col items-start justify-center gap-5 px-10 py-16">
      <span className="text-11 font-semibold tracking-caps-xl uppercase text-brown">
        404
      </span>
      <h1 className="max-w-[18ch] text-40 leading-[0.95] font-bold tracking-title">
        {title}
      </h1>
      {detail ? (
        <p className="max-w-[52ch] font-mono text-13 text-muted">{detail}</p>
      ) : null}
      <Link
        to="/roasts"
        className="cursor-pointer bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brown-dark"
      >
        Back to the log
      </Link>
    </div>
  );
}

/** Empty-table copy. Used by every list surface. */
export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-10 py-16 text-center font-mono text-13 text-dim">
      {children}
    </div>
  );
}
