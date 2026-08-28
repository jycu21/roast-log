import { useRoasters } from "../hooks/use-roasters";
import { PageHeader } from "../../../shared/ui/page-header";
import { EmptyState, RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { formatBatch } from "../../../shared/lib/format";

/**
 * Read-only administration view of the durable machine catalogue.
 *
 * The catalogue intentionally has no user-facing create, rename, retire or
 * delete semantics. Planning and logging already use this authority, so the
 * legacy mock mutations are not recreated as a second machine repository.
 */

const GRID =
  "grid grid-cols-[1fr_auto] gap-4 sm:grid-cols-[1fr_300px_90px_120px] sm:gap-4";

export function RoasterTable() {
  const { roasters, loading, error } = useRoasters();

  if (loading && roasters.length === 0) return <RoutePending />;
  if (error) return <AppErrorBoundary error={error} />;

  return (
    <div>
      <PageHeader eyebrow="Machines · status" title="Roasters">
        <span className="font-mono text-12 text-muted">
          retired machines stay on old roasts
        </span>
      </PageHeader>

      <div
        className={`${GRID} hidden rule-b-ink px-10 py-2.5 text-9 font-semibold tracking-caps-md uppercase text-muted sm:grid`}
      >
        <span>Name</span>
        <span>Type</span>
        <span className="text-right">Roasts</span>
        <span className="text-right">Status</span>
      </div>

      {roasters.length === 0 ? (
        <EmptyState>No machines are configured.</EmptyState>
      ) : null}

      {roasters.map((roaster) => (
        <div
          key={roaster.id}
          className={`${GRID} items-center rule-b-hair px-6 py-3.5 sm:px-10`}
        >
          <span className="text-17 font-semibold">{roaster.name}</span>

          <span className="text-13">
            {roaster.legacyTypeText || roaster.model || "—"}
          </span>

          <span className="font-mono text-14 sm:text-right">
            {formatBatch(roaster.roastCount)}
          </span>

          <span className="flex sm:justify-end">
            <span
              className={`rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-md uppercase ${
                roaster.active ? "bg-ink text-paper" : "bg-transparent text-muted"
              }`}
            >
              {roaster.active ? "Active" : "Retired"}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
