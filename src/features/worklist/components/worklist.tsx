import { Link } from "@tanstack/react-router";
import { useQuery } from "@apollo/client/react";
import { WorkListQuery } from "../graphql/worklist.graphql";
import { PageHeader } from "../../../shared/ui/page-header";
import { RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { EMPTY, formatDayMonth } from "../../../shared/lib/format";

/**
 * The Todo tab, ported from the design's three-column board.
 *
 * Columns are the server's `WorkItemKind`, not a client-side partition of roast
 * status. If the backend later decides a roast rested long enough to be cupped,
 * this page follows without a frontend change.
 */

const COLUMNS = [
  { kind: "ADD_DETAILS", label: "Needs details" },
  { kind: "WAIT", label: "Resting" },
  { kind: "CUP_NOW", label: "Ready to cup" },
] as const;

export function Worklist() {
  const { data, loading, error } = useQuery(WorkListQuery);

  if (error) return <AppErrorBoundary error={error} />;

  const items = data?.workItems ?? [];
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div>
      <PageHeader eyebrow={formatDayMonth(today)} title="Todo">
        <Link
          to="/roasts/new"
          className="cursor-pointer bg-ink px-6 py-4 text-12 font-semibold tracking-label-md uppercase text-paper hover:bg-brass"
        >
          Log roast
        </Link>
      </PageHeader>

      {loading && !data ? <RoutePending /> : null}

      <div className="grid grid-cols-1 rule-b-heavy md:grid-cols-3">
        {COLUMNS.map((column) => {
          const columnItems = items.filter((item) => item.kind === column.kind);

          return (
            <section
              key={column.kind}
              // Stacked on mobile, so each column needs a rule under it; side
              // by side on md, where the vertical rule does that job instead.
              className="flex flex-col rule-r-ink rule-b-hair last:border-r-0 md:border-b-0"
            >
              <div className="flex items-baseline justify-between px-6 pt-4.5 pb-3.5 sm:px-10">
                <h2 className="text-10 font-semibold tracking-caps-lg uppercase">
                  {column.label}
                </h2>
                <span className="font-mono text-22 font-semibold">
                  {columnItems.length}
                </span>
              </div>

              {columnItems.length === 0 ? (
                <p className="rule-t-hair px-6 py-5 font-mono text-12 text-dim sm:px-10">
                  Nothing here.
                </p>
              ) : null}

              {columnItems.map((item) => (
                <Link
                  key={item.id}
                  to={
                    item.kind === "CUP_NOW"
                      ? "/roasts/$roastId/cupping"
                      : "/roasts/$roastId"
                  }
                  params={{ roastId: item.roast.id }}
                  className="grid grid-cols-[34px_1fr] items-baseline gap-2.5 rule-t-hair px-6 py-3 hover:bg-surface sm:px-10"
                >
                  <span className="font-mono text-12 text-muted">
                    {item.roast.batch}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-14 font-semibold">
                      {item.roast.greenLot.name}
                    </span>
                    <span className="text-11 text-muted">{item.note}</span>
                    <span className="font-mono text-10 text-dim">
                      {formatDayMonth(item.roast.roastDate)} ·{" "}
                      {item.roast.roaster?.name ?? EMPTY}
                    </span>
                  </span>
                </Link>
              ))}
            </section>
          );
        })}
      </div>

      {!loading && items.length === 0 ? (
        <p className="px-6 py-16 text-center font-mono text-13 text-dim sm:px-10">
          Everything is cupped. Go roast something.
        </p>
      ) : null}
    </div>
  );
}
