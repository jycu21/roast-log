import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { RoastSummary, RoastVerdict, TastingNote } from "../../../shared/api/contracts";
import { api } from "../../../shared/api/client";
import { nextSort, type Sort } from "../../../shared/lib/table-sort";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCanEdit } from "../../../shared/session/can-edit";
import { LoadFailed, PageBand, errorStyle } from "../../../shared/ui/poster/page";
import { ChipSelect } from "../../../shared/ui/poster/chip-select";
import { CountHeading, EmptyBox, RestedBadge, SearchPill } from "../../../shared/ui/poster/list-parts";
import { SortHeader } from "../../../shared/ui/poster/sort-header";
import { scoreText, shortDay } from "../../../entities/roast-log/display";
import { lastPage, pageLine, pageOf } from "../../../shared/lib/paging";
import { colourOf } from "../lib/cupping-form";
import {
  COLUMNS, SCORE_BANDS, SORTABLE, VERDICTS, cupped, cuppingLabel, filterCupped, needsOutline, notCupped, restedDays, skippedCupping, sortCupped, verdictText,
  type Column, type CuppedFilters, type ScoreBand,
} from "../lib/cupping-list";

export const cuppingListResource = { key: "cupping-list", load: () => api.roastRecords() } satisfies ResourceSpec<unknown>;

/** Today as yyyy-mm-dd on this device's calendar. */
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

/** The Cupping section: roasts waiting to be cupped, then every cupping so far. */
export function CuppingListPage() {
  const { resource, reload } = useResource(cuppingListResource.load, cuppingListResource.key);
  const canEdit = useCanEdit();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ id: string; number: string; lotTitle: string; revision: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const roasts = resource.data;
  const waiting = notCupped(roasts);
  const skipped = skippedCupping(roasts);
  const done = cupped(roasts);

  const setSkipped = async (roast: Pick<RoastSummary, "id" | "number" | "lotTitle" | "revision">, skip: boolean) => {
    setBusyId(roast.id);
    setError(null);
    try {
      const updated = await api.saveCuppingQueue(roast.id, skip, roast.revision ?? 0);
      setUndo(skip ? { id: updated.id, number: updated.number, lotTitle: updated.lotTitle, revision: updated.revision ?? 0 } : null);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="list-page" style={{ display: "contents" }}>
      <PageBand title="Cupping" below={cuppingLabel(roasts)} gap={8} />
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}
      {undo ? (
        <div role="status" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 16px", background: "var(--ink)", color: "var(--paper)", fontSize: 14 }}>
          <span>Skipped <b>{undo.number}</b> ({undo.lotTitle}) — removed from cupping queue.</span>
          <button type="button" disabled={busyId === undo.id} onClick={() => void setSkipped(undo, false)}
            style={{ border: "1px solid rgba(236,236,231,.5)", borderRadius: 3, background: "transparent", color: "var(--paper)", padding: "6px 12px", fontFamily: "inherit", fontSize: 13, fontWeight: 500, cursor: "pointer" }}>
            Undo
          </button>
        </div>
      ) : null}
      <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <CountHeading title="Not cupped yet" count={waiting.length === 0 ? undefined : waiting.length} />
        {waiting.length === 0 ? (
          <EmptyBox heading="Nothing to cup" body="Roasts show up here once you record them."
            action={<Link to="/record" search={{}} className="btn" style={{ alignSelf: "flex-start" }}>Record a roast</Link>} />
        ) : (
          <div className="wait-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(340px,1fr))", gap: 16 }}>
            {waiting.map((roast) => (
              <WaitingCard key={roast.id} roast={roast} canEdit={canEdit} busy={busyId === roast.id}
                onSkip={() => void setSkipped(roast, true)} />
            ))}
          </div>
        )}
        {skipped.length === 0 ? null : (
          <details style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 500, color: "var(--muted)" }}>
              Skipped ({skipped.length})
            </summary>
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", borderTop: "1px solid var(--line-soft)" }}>
              {skipped.map((roast) => (
                <div key={roast.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "12px 0", borderBottom: "1px solid var(--line-soft)", fontSize: 14 }}>
                  <span>
                    <Link to="/roasts/$roastId" params={{ roastId: roast.id }} style={{ fontWeight: 600 }}>{roast.number}</Link>
                    {" · "}{roast.lotTitle} · <span style={{ color: "var(--muted)" }}>roasted {shortDay(roast.roastDate)}</span>
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    {canEdit ? (
                      <button type="button" disabled={busyId === roast.id} onClick={() => void setSkipped(roast, false)}
                        style={{ border: 0, background: "transparent", padding: 0, fontFamily: "inherit", fontSize: 13, fontWeight: 500, color: "var(--ink)", borderBottom: "1px solid rgba(22,21,18,.45)", cursor: "pointer" }}>
                        Restore to queue
                      </button>
                    ) : null}
                    <Link to="/cupping/new" search={{ roast: roast.id }} style={{ fontSize: 13, fontWeight: 500, color: "var(--muted)" }}>Cup anyway</Link>
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <CountHeading title="Cupped" count={done.length === 0 ? undefined : done.length} />
        {done.length === 0 ? (
          <EmptyBox heading="No cuppings yet" body="Scores and tasting notes show here after your first cupping." />
        ) : (
          <CuppedTable roasts={done} />
        )}
      </section>
    </div>
  );
}

function WaitingCard({ roast, canEdit, busy, onSkip }: { roast: RoastSummary; canEdit: boolean; busy: boolean; onSkip: () => void }) {
  const line = [roast.lotTitle, roast.chargeGrams === null ? null : `${roast.chargeGrams} g`, `roasted ${shortDay(roast.roastDate)}`]
    .filter((part) => part !== null).join(" · ");
  const next = roast.nextRoast?.trim() ?? "";
  const draft = roast.cuppingDraftSummary;
  return (
    <div className="grain" style={{ background: "var(--lime)", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <Link to="/roasts/$roastId" params={{ roastId: roast.id }} style={{ fontSize: 28, fontWeight: 500, letterSpacing: "-.02em", color: "var(--ink-text)" }}>{roast.number}</Link>
          <span style={{ fontSize: 14 }}>{line}</span>
        </div>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="lbl" style={{ color: "var(--ink)" }}>Rested</span>
          <RestedBadge days={restedDays(roast, today())} />
        </span>
      </div>
      {draft ? (
        <span className="lbl" style={{ color: "var(--ink)" }}>Draft saved · {draft.scoredCount}/8 scored</span>
      ) : null}
      {next === "" ? null : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: "1px solid var(--ink)", paddingTop: 10 }}>
          <span className="lbl" style={{ color: "var(--ink)" }}>Next roast notes / changes</span>
          <span style={{ fontSize: 14 }}>{next}</span>
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <Link to="/cupping/new" search={{ roast: roast.id }} className="btn" style={{ borderRadius: 999 }}>
          {draft ? "Resume draft" : "Cup this roast"}
        </Link>
        {canEdit ? (
          <button type="button" disabled={busy} onClick={onSkip} aria-label={`Skip cupping for ${roast.number}`}
            style={{ height: 48, padding: "0 18px", borderRadius: 999, border: "1px solid rgba(22,21,18,.45)", background: "transparent", color: "var(--ink-text)", fontFamily: "inherit", fontSize: 14, fontWeight: 500, cursor: "pointer" }}>
            Skip
          </button>
        ) : null}
      </div>
    </div>
  );
}

const NO_FILTERS: CuppedFilters = { lotId: null, score: "Any", verdict: null, search: "" };

function CuppedTable({ roasts }: { roasts: readonly RoastSummary[] }) {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<CuppedFilters>(NO_FILTERS);
  const [sort, setSort] = useState<Sort<Column>>(null);
  const [page, setPage] = useState(0);
  const filter = (patch: Partial<CuppedFilters>) => { setFilters((was) => ({ ...was, ...patch })); setPage(0); };
  const shown = sortCupped(filterCupped(roasts, filters), sort);
  const lots = [...new Map(roasts.map((roast) => [roast.lotId, roast.lotTitle])).entries()];
  const last = lastPage(shown.length);
  return (
    <>
      <div className="chip-row" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <ChipSelect label="Lot" value={filters.lotId ?? ""} onChange={(v) => filter({ lotId: v === "" ? null : v })}
          options={[["", "Any"], ...lots]} />
        <ChipSelect label="Score" value={filters.score === "Any" ? "" : filters.score} onChange={(v) => filter({ score: (v === "" ? "Any" : v) as ScoreBand })}
          options={SCORE_BANDS.map((band): [string, string] => [band === "Any" ? "" : band, band])} />
        <ChipSelect label="Roast level" value={filters.verdict ?? ""} onChange={(v) => filter({ verdict: v === "" ? null : (v as RoastVerdict) })}
          options={[["", "Any"], ...VERDICTS]} />
        <SearchPill label="Search cuppings" placeholder="Roast, lot or tasting note" value={filters.search} onChange={(search) => filter({ search })} />
      </div>
      <div className="list-scroll" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 940, borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {COLUMNS.map((column) => SORTABLE.includes(column) ? (
                <SortHeader key={column} column={column} sort={sort} defaultColumn="Cupped" align={column === "SCA" ? "right" : undefined}
                  onSort={() => { setSort(nextSort(sort, column)); setPage(0); }} />
              ) : <th key={column} className="th" scope="col">{column}</th>)}
            </tr>
          </thead>
          <tbody>
            {pageOf(shown, page).map((roast) => (
              <tr key={roast.id} onClick={() => void navigate({ to: "/roasts/$roastId", params: { roastId: roast.id } })}
                style={{ borderBottom: "1px solid var(--line)", cursor: "pointer" }}>
                <td className="td" style={{ height: 56 }}>{roast.cuppedOn === null ? "" : shortDay(roast.cuppedOn)}</td>
                <td className="td" style={{ fontWeight: 600 }}>
                  <Link to="/roasts/$roastId" params={{ roastId: roast.id }} onClick={(event) => event.stopPropagation()} style={{ color: "inherit" }}>{roast.number}</Link>
                </td>
                <td className="td">{roast.lotTitle}</td>
                <td className="td"><RestedBadge days={restedDays(roast, today())} /></td>
                <td className="td" style={{ textAlign: "right", fontWeight: 600, fontSize: 16 }}>{scoreText(roast.score)}</td>
                <td className="td"><div style={{ display: "flex", gap: 6 }}>{roast.tastingNotes.map((note) => <NoteChip key={note.word} note={note} />)}</div></td>
                <td className="td">{verdictText(roast.verdict)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? (
          <div style={{ padding: "40px 0", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 14, borderBottom: "1px solid var(--line)" }}>
            <span style={{ fontSize: 20, fontWeight: 500 }}>No cuppings match.</span>
            <button type="button" className="chip" onClick={() => filter(NO_FILTERS)}>Clear filters</button>
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "center", fontSize: 13, color: "var(--muted)" }}>
        <span>{pageLine(page, shown.length)} · 100 per page</span>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="chip" disabled={page === 0} style={page === 0 ? { opacity: 0.45 } : undefined} onClick={() => setPage((p) => p - 1)}>Newer</button>
          <button type="button" className="chip" disabled={page >= last} style={page >= last ? { opacity: 0.45 } : undefined} onClick={() => setPage((p) => p + 1)}>Older</button>
        </div>
      </div>
    </>
  );
}

function NoteChip({ note }: { note: TastingNote }) {
  const colour = colourOf(note) ?? "#5E5C55";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 26, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 999, fontSize: 13, background: "var(--card)" }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: colour, boxShadow: needsOutline(colour) ? "inset 0 0 0 1px rgba(22,21,18,.35)" : undefined }} />
      {note.word.toLowerCase()}
    </span>
  );
}
