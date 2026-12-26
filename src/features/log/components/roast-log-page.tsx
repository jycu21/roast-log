import { RoastCurve } from "../../../entities/roast-log/roast-curve";
import { SortHeader } from "../../../shared/ui/poster/sort-header";
import { lastPage, pageLine, pageOf } from "../../../shared/lib/paging";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { Lot, RoastSummary } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { RoasterChip } from "../../../shared/roaster/roaster-chip";
import { useCanEdit } from "../../../shared/session/can-edit";
import { ChipSelect } from "../../../shared/ui/poster/chip-select";
import { LoadFailed, PageBand } from "../../../shared/ui/poster/page";
import { SearchIcon } from "../../../shared/ui/poster/icons";
import { PANEL_WIDTH_DEFAULT, PANEL_WIDTH_MAX, PANEL_WIDTH_MIN, clampPanelWidth, dtrFraction, restDays } from "../../../entities/roast-log/maths";
import { BLANK, agtronDeltaText, clockText, formatDay, lotTitle, percentText, scoreText, shortDay, weightLossText } from "../../../entities/roast-log/display";
import { exactGaps, real } from "../../../entities/run-sheet/trial";
import { ExpandablePhoto } from "../../../shared/ui/poster/expandable-photo";
import {
  COLUMNS, EXACT_FILTERS, SCORE_FILTERS, filterRoasts, nextSort, sortRoasts, totals,
  type ExactFilter, type Filters, type ScoreFilter, type Sort,
} from "../lib/log";

const WIDTH_KEY = "roast-log.panel-width";
const NOT_RECORDED = "Not recorded";

const load = async () => {
  const [roasts, lots, drafts] = await Promise.all([api.roastRecords(), api.greenLots(), api.draftRoasts()]);
  return { roasts, lots: lots.lots, drafts };
};

const storedWidth = () => {
  try {
    const saved = Number(window.localStorage.getItem(WIDTH_KEY));
    return saved > 0 ? clampPanelWidth(saved) : PANEL_WIDTH_DEFAULT;
  } catch {
    return PANEL_WIDTH_DEFAULT;
  }
};

export const roastLogResource = { key: "roast-log", load } satisfies ResourceSpec<unknown>;

export function RoastLogPage() {
  const { resource, reload } = useResource(roastLogResource.load, roastLogResource.key);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  return <RoastLog roasts={resource.data.roasts} lots={resource.data.lots} drafts={resource.data.drafts} />;
}

function RoastLog({ roasts, lots, drafts }: { roasts: readonly RoastSummary[]; lots: readonly Lot[]; drafts: readonly RoastSummary[] }) {
  const { current } = useCurrentRoaster();
  const canEdit = useCanEdit();
  const location = useLocation();
  const searchBox = useRef<HTMLInputElement>(null);
  const [filters, setFilters] = useState<Filters>({ roasterId: null, lotId: null, grams: null, score: "Any", search: "", exact: "Any" });
  const [sort, setSort] = useState<Sort>(null);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [width, setWidth] = useState(storedWidth);
  const drag = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    if (location.hash === "search") searchBox.current?.focus();
  }, [location.hash]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      // A browser that refuses storage keeps the width for this visit only.
    }
  }, [width]);

  const roasterId = current?.id ?? null;
  const shown = sortRoasts(filterRoasts(roasts, filters, lots), sort);
  const onPage = pageOf(shown, Math.min(page, lastPage(shown.length)));
  const selected = onPage.find((r) => r.id === picked) ?? onPage[0] ?? null;
  const first = roasts.reduce<string | null>((day, r) => (day === null || r.roastDate < day ? r.roastDate : day), null);
  const lotsUsed = lots.filter((lot) => roasts.some((r) => r.lotId === lot.id));
  const sizes = [...new Set(roasts.flatMap((r) => (r.chargeGrams === null ? [] : [r.chargeGrams])))].sort((a, b) => b - a);
  const newestLot = lots[0] ?? null;
  const pending = drafts.length;

  const filter = (next: Partial<Filters>) => {
    setFilters((now) => ({ ...now, ...next }));
    setPage(0);
  };

  const resize = (next: number) => setWidth(clampPanelWidth(next));

  return (
    <div className="log" style={{ display: "contents" }}>
      <PageBand
        title="Roast log"
        gap={8}
        below={first === null ? "All roasters" : `All roasters · logging since ${formatDay(first).replace(/^0/, "")}`}
        actions={
          <div style={{ display: "flex", gap: 8 }}>
            <Link to="/compare" search={{}} style={planButton}>Compare roasts</Link>
            {newestLot === null ? (
              <Link to="/green-lots/new" style={planButton}>Plan a roast</Link>
            ) : (
              <Link to="/plans/new" search={{ lotId: newestLot.id, ...(roasterId === null ? {} : { roasterId }) }} style={planButton}>Plan a roast</Link>
            )}
            <Link to="/record" search={{}} style={recordButton}>
              Record roast <span aria-hidden="true" style={{ fontSize: 20, marginLeft: 10 }}>↘</span>
            </Link>
          </div>
        }
      />

      <div className="log-summary">
        <Link to="/pending" className={pending === 0 ? undefined : "grain"} style={{ ...tile, background: pending === 0 ? "var(--card)" : "var(--lime)" }}>
          <span style={tileText}>
            <span style={tileCount}>{pending}</span>{" "}
            <span style={tileTitle}>{pending === 1 ? "roast" : "roasts"} to finish</span>
          </span>
          <span aria-hidden="true" style={{ fontSize: 22 }}>→</span>
        </Link>
        <ExactCard roasts={roasts} />
        <section aria-label="Totals" style={{ border: "1.5px solid var(--ink)", padding: "14px 18px", display: "flex", flexDirection: "column", gap: 7, minWidth: 0 }}>
          <span className="lbl" style={{ color: "var(--ink)" }}>Total {roasts.length} {roasts.length === 1 ? "roast" : "roasts"}</span>
          {totals(roasts).map((total) => (
            <div key={total.label} style={{ display: "grid", gridTemplateColumns: "minmax(0, 124px) minmax(40px, 1fr) auto", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>{total.label}</span>
              <div aria-hidden="true" style={{ height: 10, background: "var(--line-soft)" }}>
                <div style={{ height: 10, width: `${total.pct}%`, background: "var(--green)" }} />
              </div>
              <span style={{ fontSize: 13, textAlign: "right", whiteSpace: "nowrap" }}>
                <span style={{ fontWeight: 600 }}>{total.count}</span> <span style={{ color: "#3A403C" }}>· {total.pct}%</span>
              </span>
            </div>
          ))}
        </section>
      </div>

      <section className="log-browser" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <h2 style={{ margin: 0, fontSize: 28, fontWeight: 500, letterSpacing: "-.02em" }}>
          All roasts <sup style={{ fontSize: 13, fontWeight: 500 }}>{shown.length === roasts.length ? roasts.length : `${shown.length} of ${roasts.length}`}</sup>
        </h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <RoasterChip value={filters.roasterId} onPick={(roasterId) => filter({ roasterId })} />
          <ChipSelect label="Lot" value={filters.lotId ?? ""} onChange={(v) => filter({ lotId: v === "" ? null : v })}
            options={[["", "Any"], ...lotsUsed.map((lot): [string, string] => [lot.id, lotTitle(lot)])]} />
          <ChipSelect label="Batch" value={filters.grams === null ? "" : String(filters.grams)} onChange={(v) => filter({ grams: v === "" ? null : Number(v) })}
            options={[["", "Any"], ...sizes.map((g): [string, string] => [String(g), `${g} g`])]} />
          <ChipSelect label="Score" value={filters.score === "Any" ? "" : filters.score} onChange={(v) => filter({ score: (v === "" ? "Any" : v) as ScoreFilter })}
            options={SCORE_FILTERS.map((s): [string, string] => [s === "Any" ? "" : s, s])} />
          <ChipSelect label="Exact numbers" value={filters.exact === "Any" || !filters.exact ? "" : filters.exact} onChange={(v) => filter({ exact: (v === "" ? "Any" : v) as ExactFilter })}
            options={EXACT_FILTERS.map((s): [string, string] => [s === "Any" ? "" : s, s])} />
          <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 12px", borderRadius: 999, background: "var(--card)", minWidth: 180 }}>
            <SearchIcon size={16} stroke="#5E5C55" weight={1.8} />
            <span className="vh">Search roasts</span>
            <input ref={searchBox} type="search" className="log-search" placeholder="Lot, note or roast no." value={filters.search} onChange={(event) => filter({ search: event.target.value })}
              style={{ border: 0, background: "transparent", outline: "none", width: "100%", fontFamily: "inherit", color: "var(--ink)" }} />
          </label>
        </div>

        <div className="log-panes">
          <div className="log-list-pane" style={{ flex: "1 1 0", minWidth: 360, display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="log-table-scroll" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", minWidth: 580, borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {COLUMNS.map((column) => (
                      <SortHeader key={column} column={column} sort={sort} defaultColumn="Date" align={column === "SCA" ? "center" : undefined} onSort={() => setSort(nextSort(sort, column))} />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {onPage.map((roast) => {
                    const on = roast.id === selected?.id;
                    const rest = restDays(roast.roastDate, roast.cuppedOn);
                    return (
                      <tr key={roast.id} onClick={() => setPicked(roast.id)} aria-selected={on}
                        style={{ backgroundColor: on ? "var(--green-light)" : "transparent", color: on ? "var(--ink)" : "var(--ink-text)", borderBottom: `1px solid ${on ? "var(--green-light)" : "var(--line)"}`, cursor: "pointer" }}>
                        <td className="td">
                          <button type="button" onClick={() => setPicked(roast.id)}
                            style={{ border: 0, background: "transparent", padding: 0, fontSize: 14, fontWeight: 600, color: "inherit", cursor: "pointer", fontFamily: "inherit" }}>
                            {roast.number}
                          </button>
                        </td>
                        <td className="td">{shortDay(roast.roastDate)}</td>
                        <td className="td" style={{ fontWeight: 500 }}>
                          {roast.lotTitle}
                          <div style={{ fontSize: 12, fontWeight: 400, color: "var(--muted)" }}>
                            {roast.roasterName ?? NOT_RECORDED}
                            {roast.planName && <> · <span>{roast.planName}</span></>}
                          </div>
                        </td>
                        <td className="td">{roast.chargeGrams === null ? BLANK : `${roast.chargeGrams} g`}</td>
                        <td className="td">{clockText(roast.firstCrackSeconds)}</td>
                        <td className="td">{clockText(roast.dropSeconds)}</td>
                        <td className="td">{percentText(dtrFraction(roast.firstCrackSeconds, roast.dropSeconds))}</td>
                        <td className="td" style={{ fontWeight: 600, textAlign: "center" }}>
                          {roast.score === null && !roast.skipCupping && canEdit ? <CupLink roastId={roast.id} /> : scoreText(roast.score)}
                        </td>
                        <td className="td">{rest === null ? BLANK : `${rest} d`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, color: "var(--muted)" }}>
              <span>{pageLine(Math.min(page, lastPage(shown.length)), shown.length)} · 100 per page</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="chip" disabled={page === 0} style={page === 0 ? { opacity: 0.45 } : undefined} onClick={() => setPage((p) => p - 1)}>Newer</button>
                <button type="button" className="chip" disabled={page >= lastPage(shown.length)} style={page >= lastPage(shown.length) ? { opacity: 0.45 } : undefined} onClick={() => setPage((p) => p + 1)}>Older</button>
              </div>
            </div>
          </div>

          {selected === null ? null : (
            <>
              <button
                type="button"
                className="pane-handle"
                role="separator"
                aria-orientation="vertical"
                aria-label="Drag to resize the photo panel. Arrow keys work too."
                aria-valuenow={width}
                aria-valuemin={PANEL_WIDTH_MIN}
                aria-valuemax={PANEL_WIDTH_MAX}
                title="Drag to resize"
                onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = { x: event.clientX, width };
                }}
                onPointerMove={(event) => {
                  if (drag.current) resize(drag.current.width - (event.clientX - drag.current.x));
                }}
                onPointerUp={() => { drag.current = null; }}
                onKeyDown={(event: KeyboardEvent) => {
                  if (event.key === "ArrowLeft") { event.preventDefault(); resize(width + 24); }
                  if (event.key === "ArrowRight") { event.preventDefault(); resize(width - 24); }
                }}
                style={{ alignSelf: "stretch", flex: "0 0 20px", minHeight: 240, border: 0, background: "transparent", cursor: "col-resize", display: "flex", justifyContent: "center", padding: 0, touchAction: "none" }}
              >
                <span aria-hidden="true" style={{ width: 2, background: "var(--line)" }} />
              </button>
              <SelectedRoast roast={selected} lot={lots.find((lot) => lot.id === selected.lotId) ?? null} width={width} />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

/** Straight to cupping a roast that has none yet. */
function CupLink({ roastId, big = false }: { roastId: string; big?: boolean }) {
  return (
    <Link to="/cupping/new" search={{ roast: roastId }} onClick={(event) => event.stopPropagation()} className="btn"
      // Every Cup button is a pill, like the filter chips.
      style={{ height: big ? 44 : 36, padding: big ? "0 18px" : "0 14px", fontSize: big ? 14 : 13, gap: 6, whiteSpace: "nowrap", borderRadius: 999 }}>
      {big ? "Cup this roast" : "Cup"} <span aria-hidden="true">→</span>
    </Link>
  );
}

function SelectedRoast({ roast, lot, width }: { roast: RoastSummary; lot: Lot | null; width: number }) {
  const canEdit = useCanEdit();
  const rest = restDays(roast.roastDate, roast.cuppedOn);
  const agtronDelta = agtronDeltaText(roast.colour);
  const roaster = roast.roasterName ?? "Roaster";
  return (
    <aside className="log-detail-pane" aria-label="Selected roast" style={{ flex: `0 1 ${width}px`, maxWidth: "100%", boxSizing: "border-box", background: "var(--card)", padding: "20px 22px 22px", display: "flex", flexDirection: "column", gap: 22 }}>
      <RoastCurve roast={roast}>
        {roast.photoId === null ? (
          <div role="img" aria-label={`${roaster} screen at drop`} style={{ aspectRatio: "4 / 3", background: "var(--line-soft)" }} />
        ) : (
          <ExpandablePhoto key={roast.photoId} url={`/api/attachments/${encodeURIComponent(roast.photoId)}/content`} alt={`${roaster} screen at drop`} />
        )}
      </RoastCurve>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 56, lineHeight: 1, fontWeight: 500, letterSpacing: "-.05em" }}>{roast.number}</span>
          <span style={{ fontSize: 18 }}>{lot?.name ?? roast.lotTitle}</span>
          <span className="lbl">Process · {lot?.process ?? NOT_RECORDED}</span>
          <span className="lbl">Variety · {lot?.variety ?? NOT_RECORDED}</span>
          <span className="lbl">{[shortDay(roast.roastDate), roast.chargeGrams === null ? null : `${roast.chargeGrams} g`].filter(Boolean).join(" · ")}</span>
        </div>
        {roast.score === null ? (
          <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
            <span style={{ fontSize: 56, lineHeight: 1, fontWeight: 500, letterSpacing: "-.05em" }}>{BLANK}</span>
            <span className="lbl">{roast.skipCupping ? "Cupping skipped" : "Not cupped yet"}</span>
            {canEdit && !roast.skipCupping ? <span style={{ marginTop: 6 }}><CupLink roastId={roast.id} big /></span> : null}
          </div>
        ) : (
          // The score opens this roast's cupping, to correct it or cup again; the arrow says so where nothing hovers.
          <Link to="/cupping/new" search={{ roast: roast.id }} className="score-link"
            aria-label={`Score ${scoreText(roast.score)}${rest === null ? "" : `, ${rest} days rest`}. Open this cupping`}>
            <span style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
              <span style={{ fontSize: 56, lineHeight: 1, fontWeight: 500, letterSpacing: "-.05em" }}>{scoreText(roast.score)}</span>
              <svg className="score-arrow" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" style={{ marginTop: 2 }}><path d="M6 18L18 6M8 6h10v10" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
            </span>
            {rest === null ? null : <span className="lbl" style={{ color: "inherit" }}>{rest}d rest</span>}
          </Link>
        )}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: "18px 16px", padding: "18px 0", borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)" }}>
        <Fact label="Actual charge BT">{roast.chargeC === null ? BLANK : `${roast.chargeC} °C`}</Fact>
        <Fact label="First crack">{clockText(roast.firstCrackSeconds)}</Fact>
        <Fact label="Drop">{clockText(roast.dropSeconds)}{roast.dropTempC === null ? null : ` · ${roast.dropTempC}°`}</Fact>
        <Fact label="DTR">{percentText(dtrFraction(roast.firstCrackSeconds, roast.dropSeconds))}</Fact>
        <Fact label="Weight loss">{weightLossText(roast.chargeGrams, roast.roastedGrams, false)}</Fact>
        <Fact label="Agtron">
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px 12px", flexWrap: "wrap", lineHeight: 1.15 }}>
            <span style={{ display: "inline-flex", flexDirection: "column" }}>
              <span>{roast.colour.bean ?? BLANK} <span style={smallMuted}>bean</span></span>
              <span>{roast.colour.ground ?? BLANK} <span style={smallMuted}>ground</span></span>
            </span>
            {agtronDelta === null ? null : (
              <span style={{ fontSize: 17, fontWeight: 500, color: "var(--ink-text)", whiteSpace: "nowrap" }}>{agtronDelta}</span>
            )}
          </span>
        </Fact>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="lbl">Roast notes</span>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>{roast.notes.trim() === "" ? BLANK : roast.notes}</p>
      </div>
      <div className="grain" style={{ background: "var(--lime-soft)", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="lbl" style={{ color: "var(--ink)" }}>Next roast notes / changes</span>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.4, fontWeight: 500, whiteSpace: "pre-line" }}>{roast.nextRoast?.trim() ? roast.nextRoast : BLANK}</p>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <Link to="/roasts/$roastId" params={{ roastId: roast.id }} style={{ ...panelButton, background: "var(--ink)", color: "var(--paper)" }}>View roast</Link>
        <Link to="/plans/new" search={{ lotId: roast.lotId, ...(roast.chargeGrams === null ? {} : { grams: roast.chargeGrams }), ...(roast.roasterId === null ? {} : { roasterId: roast.roasterId }) }}
          style={{ ...panelButton, background: "var(--line-soft)" }}>Plan next roast</Link>
      </div>
    </aside>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <span className="lbl" style={{ whiteSpace: "nowrap" }}>{label}</span>
      <span style={{ fontSize: 22, fontWeight: 500 }}>{children}</span>
    </div>
  );
}

const smallMuted: CSSProperties = { fontSize: 12, fontWeight: 400, color: "var(--muted)" };
const planButton: CSSProperties = { height: 48, padding: "0 20px", display: "flex", alignItems: "center", borderRadius: 3, background: "var(--line-soft)", color: "var(--ink-text)", fontSize: 15, fontWeight: 500 };
const recordButton: CSSProperties = { height: 48, padding: "0 22px", display: "flex", alignItems: "center", borderRadius: 3, background: "var(--ink)", color: "var(--paper)", fontSize: 15, fontWeight: 500 };
const panelButton: CSSProperties = { flex: 1, height: 48, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 3, fontSize: 15, fontWeight: 500 };

const tile: CSSProperties = { padding: "16px 20px", display: "flex", justifyContent: "space-between", gap: 16, color: "var(--ink)", textDecoration: "none", minWidth: 0 };
const tileText: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 };
const tileCount: CSSProperties = { fontSize: 34, lineHeight: 1, fontWeight: 500, letterSpacing: "-.03em" };
const tileTitle: CSSProperties = { fontSize: 15, fontWeight: 600 };

/** Roasts are only compared on numbers marked Exact: how many roasts are short of them, and which numbers. */
function ExactCard({ roasts }: { roasts: readonly RoastSummary[] }) {
  const finished = roasts.filter(real);
  const short = finished.filter((r) => exactGaps(r).length > 0);
  const missing = ([["Weight loss", "weights"], ["First crack BT", "first crack BT"], ["Drying time", "dry end"], ["Development time", "first crack and drop times"]] as const)
    .filter(([name]) => short.some((r) => exactGaps(r).includes(name))).map(([, label]) => label);
  return (
    <Link to="/comparison-data" style={{ ...tile, background: "var(--card)" }}>
      <span style={tileText}>
        <span style={tileCount}>{short.length}</span>{" "}
        <span style={tileTitle}>{short.length === 1 ? "roast" : "roasts"} missing exact numbers</span>
        {missing.length === 0 ? null : <>{" "}<span className="tile-detail" style={{ fontSize: 13 }}>Missing {missing.join(", ")}.</span></>}
      </span>
      <span aria-hidden="true" style={{ fontSize: 22 }}>→</span>
    </Link>
  );
}
