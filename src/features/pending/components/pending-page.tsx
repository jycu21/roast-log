import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { RoastSummary } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { useCanEdit } from "../../../shared/session/can-edit";
import { EmptyBox } from "../../../shared/ui/poster/list-parts";
import { LoadFailed, PageBand, helperStyle } from "../../../shared/ui/poster/page";
import { BLANK, shortDay } from "../../../entities/roast-log/display";
import { byDay, finishOrder, localTime, pendingLine } from "../lib/pending";

export const pendingResource = { key: "pending", load: api.draftRoasts } satisfies ResourceSpec<RoastSummary[]>;

export function PendingPage() {
  const { resource, reload } = useResource(pendingResource.load, pendingResource.key);
  const { current } = useCurrentRoaster();
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const drafts = resource.data.filter((r) => current === null || r.roasterId === current.id);
  return <Pending drafts={drafts} />;
}

function Pending({ drafts }: { drafts: RoastSummary[] }) {
  const canEdit = useCanEdit();
  const groups = byDay(drafts);
  const first = finishOrder(drafts)[0];

  return (
    <div className="pending" style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 640 }}>
      <PageBand title="Roasts to finish" below={drafts.length === 0 ? undefined : pendingLine(drafts, groups.length === 1 ? groups[0]!.day : null)} gap={10} />
      {drafts.length === 0 ? <EmptyBox heading="No roasts to finish." /> : null}
      {groups.map((group) => (
        <section key={group.day} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {groups.length > 1 ? <span className="lbl" style={{ color: "var(--ink)" }}>{shortDay(group.day)}</span> : null}
          {group.roasts.map((roast) => {
            const card = (
              <>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 20, fontWeight: 600 }}>{roast.number}</span>
                  <span style={{ fontSize: 13 }}>{roast.lotTitle} · {roast.chargeGrams ?? BLANK} g green · {localTime(roast.roastedAt)}</span>
                </div>
                <span className="lbl" style={{ color: "var(--ink)", border: "1px solid var(--ink)", padding: "3px 6px", whiteSpace: "nowrap" }}>
                  To finish
                </span>
              </>
            );
            const style = { background: "var(--card)", border: "1px solid var(--line)", padding: 14, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, color: "inherit", textDecoration: "none" } as const;
            return canEdit
              ? <Link key={roast.id} to="/roasts/$roastId/record" params={{ roastId: roast.id }} search={{ pending: true }} style={style}>{card}</Link>
              : <Link key={roast.id} to="/roasts/$roastId" params={{ roastId: roast.id }} style={style}>{card}</Link>;
          })}
        </section>
      ))}
      {canEdit && <Link to="/record" search={{}} className="btn" style={{ width: "100%", boxSizing: "border-box", height: 56, fontSize: 16, padding: 0 }}>+ Record next roast</Link>}
      {!canEdit || first === undefined ? null : (
        <>
          <Link to="/roasts/$roastId/record" params={{ roastId: first.id }} search={{ pending: true }} className="btn2" style={{ width: "100%", boxSizing: "border-box", padding: 0 }}>
            Finish details · {drafts.length}
          </Link>
          <span style={helperStyle}>Finish details takes you through each roast: times and temperatures from the photos, settings you changed, Agtron and notes.</span>
        </>
      )}
    </div>
  );
}
