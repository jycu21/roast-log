import { useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { Lot, RoastSummary } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { LoadFailed, PageBand } from "../../../shared/ui/poster/page";
import { BLANK, clockText, formatDay, roastLevelText, scoreText } from "../../../entities/roast-log/display";
import { restDays } from "../../../entities/roast-log/maths";
import { chartable, filterCompare, missingOf, momentsOf, phasesOf, profileOf, type CompareFilters, type Moment } from "../lib/compare";

/** Five lines is as many as the eye can follow; the colours are checked in this order on the page background. */
const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"];
const MAX = PALETTE.length;
const NOT_CHARTABLE = "Needs an Exact charge BT and two more Exact milestones";

const load = async () => {
  const [roasts, lots] = await Promise.all([api.roastRecords(), api.greenLots()]);
  return { roasts, lots: lots.lots };
};

export const compareResource = { key: "compare-roasts", load } satisfies ResourceSpec<unknown>;

export function ComparePage({ roastIds }: { roastIds?: readonly string[] }) {
  const { resource, reload } = useResource(compareResource.load, compareResource.key);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  return <Compare roasts={resource.data.roasts} lots={resource.data.lots} roastIds={roastIds} />;
}

const momentText = (m: Moment | undefined) => (m === undefined ? BLANK : m.c === null ? `${clockText(m.seconds)} · no BT` : `${clockText(m.seconds)} · ${m.c} °C`);

function Compare({ roasts, lots, roastIds }: { roasts: readonly RoastSummary[]; lots: readonly Lot[]; roastIds?: readonly string[] }) {
  const newest = [...roasts].sort((a, b) => b.roastedAt.localeCompare(a.roastedAt));
  // Each roast keeps its colour while it is on the chart, whatever else is ticked or unticked.
  const [slots, setSlots] = useState<Record<string, number>>(() => {
    const from = roastIds?.length ? newest.filter((r) => roastIds.includes(r.id)) : newest;
    const start = from.filter((r) => chartable(r) && r.roasterId === from[0]?.roasterId).slice(0, roastIds?.length ? MAX : 3);
    return Object.fromEntries(start.map((r, i) => [r.id, i]));
  });
  // One roaster at a time: the same numbers on two roasters don't mean the same roast.
  const [filters, setFilters] = useState<CompareFilters>(() => ({ roasterId: (roastIds?.length ? newest.find((r) => roastIds.includes(r.id)) : newest[0])?.roasterId ?? null, lotId: null, grams: null, query: "" }));
  const [tab, setTab] = useState<"overlay" | "missing">("overlay");
  const shown = filterCompare(newest, filters);
  const picked = newest.filter((r) => r.id in slots);
  const full = picked.length >= MAX;
  const colourOf = (r: RoastSummary) => PALETTE[slots[r.id]!]!;
  const toggle = (r: RoastSummary) => setSlots((current) => {
    if (r.id in current) { const { [r.id]: _gone, ...rest } = current; return rest; }
    const used = Object.values(current);
    if (used.length >= MAX) return current;
    let free = 0;
    while (used.includes(free)) free++;
    return { ...current, [r.id]: free };
  });
  const coffees = lots.filter((lot) => roasts.some((r) => r.lotId === lot.id));
  const roasters = [...new Map(roasts.flatMap((r) => (r.roasterId ? [[r.roasterId, r.roasterName ?? r.roasterId] as const] : []))).entries()];
  const sizes = [...new Set(roasts.map((r) => r.chargeGrams).filter((g): g is number => g !== null))].sort((a, b) => b - a);
  const tabStyle = (on: boolean): CSSProperties => ({
    height: 40, padding: "0 16px", border: 0, borderBottom: on ? "3px solid var(--ink)" : "3px solid transparent",
    background: "transparent", fontSize: 15, fontWeight: on ? 600 : 500, color: on ? "var(--ink-text)" : "var(--muted)", cursor: "pointer",
  });

  return (
    <>
      <PageBand
        above={<Link to="/" className="lbl">Roast log /</Link>}
        title="Compare roasts"
        below={`${roasts.length} ${roasts.length === 1 ? "roast" : "roasts"} · ${coffees.length} ${coffees.length === 1 ? "coffee" : "coffees"}`}
      />

      <div role="tablist" aria-label="Compare" style={{ display: "flex", gap: 4, borderBottom: "1px solid var(--line)" }}>
        <button type="button" role="tab" id="tab-overlay" aria-selected={tab === "overlay"} aria-controls="panel-overlay" style={tabStyle(tab === "overlay")} onClick={() => setTab("overlay")}>Overlay</button>
        <button type="button" role="tab" id="tab-missing" aria-selected={tab === "missing"} aria-controls="panel-missing" style={tabStyle(tab === "missing")} onClick={() => setTab("missing")}>Missing numbers</button>
      </div>

      <section style={{ minWidth: 0, display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
        <label style={fieldStyle}>
          <span className="lbl">Roaster</span>
          <select className="in" aria-label="Roaster" value={filters.roasterId ?? ""} onChange={(e) => { setFilters({ ...filters, roasterId: e.target.value || null }); setSlots({}); }}>
            {roasters.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label style={fieldStyle}>
          <span className="lbl">Coffee</span>
          <select className="in" aria-label="Coffee" value={filters.lotId ?? ""} onChange={(e) => setFilters({ ...filters, lotId: e.target.value || null })}>
            <option value="">All coffees</option>
            {coffees.map((lot) => <option key={lot.id} value={lot.id}>{lot.name}</option>)}
          </select>
        </label>
        <label style={fieldStyle}>
          <span className="lbl">Batch size</span>
          <select className="in" aria-label="Batch size" value={filters.grams ?? ""} onChange={(e) => setFilters({ ...filters, grams: e.target.value ? Number(e.target.value) : null })}>
            <option value="">All sizes</option>
            {sizes.map((g) => <option key={g} value={g}>{g} g</option>)}
          </select>
        </label>
        <label style={{ ...fieldStyle, flex: "2 1 220px" }}>
          <span className="lbl">Roast or profile name</span>
          <input className="in" type="search" aria-label="Roast or profile name" placeholder="R-008 or V4.3" value={filters.query}
            onChange={(e) => setFilters({ ...filters, query: e.target.value })} />
        </label>
        <span className="lbl" style={{ paddingBottom: 12 }}>{shown.length} of {roasts.length}</span>
      </section>

      {tab === "missing" ? <Missing roasts={shown} /> : (
        <div id="panel-overlay" role="tabpanel" aria-labelledby="tab-overlay" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="card" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={h2Style}>Roasts on the chart</h2>
            {picked.length === 0
              ? <p style={mutedText}>Tick roasts in the list below.</p>
              : <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {picked.map((r) => (
                    <span key={r.id} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 36, padding: "0 4px 0 12px", border: "1px solid var(--ink)", borderRadius: 999, fontSize: 14 }}>
                      <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 999, background: colourOf(r) }} />
                      <b style={{ fontWeight: 600 }}>{r.number}</b>{profileOf(r) && <span style={{ color: "var(--muted)" }}>{profileOf(r)}</span>}
                      <button type="button" aria-label={`Take ${r.number} off the chart`} onClick={() => toggle(r)}
                        style={{ width: 28, height: 28, border: 0, borderRadius: 999, background: "transparent", cursor: "pointer", fontSize: 16 }}>×</button>
                    </span>
                  ))}
                </div>}
            <div style={{ overflowX: "auto", maxHeight: 360, overflowY: "auto" }}>
              <table aria-label="Roasts" style={{ width: "100%", minWidth: 680, borderCollapse: "collapse" }}>
                <thead><tr>{["On chart", "Roast", "Date", "Coffee", "Batch", "Profile", "First crack · drop"].map((h) => <th key={h} className="th" style={stickyHead}>{h}</th>)}</tr></thead>
                <tbody>{shown.map((r) => {
                  const on = r.id in slots;
                  const can = chartable(r);
                  return (
                    <tr key={r.id} style={{ opacity: can ? 1 : 0.6, borderBottom: "1px solid var(--line)" }}>
                      <td className="td"><input type="checkbox" aria-label={`${r.number} on the chart`} checked={on} disabled={!can || (!on && full)}
                        onChange={() => toggle(r)} style={{ width: 20, height: 20 }} /></td>
                      <td className="td" style={{ fontWeight: 600 }}>{r.number}</td>
                      <td className="td">{formatDay(r.roastDate)}</td>
                      <td className="td">{r.lotTitle}</td>
                      <td className="td">{r.chargeGrams === null ? BLANK : `${r.chargeGrams} g`}</td>
                      <td className="td">{profileOf(r) ?? BLANK}</td>
                      <td className="td" style={{ color: can ? undefined : "var(--muted)" }}>
                        {can ? `${clockText(r.firstCrackSeconds)} · ${clockText(r.dropSeconds)}` : NOT_CHARTABLE}
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </section>

          {picked.length > 0 && <>
            <MomentsChart roasts={picked} colourOf={colourOf} />
            <Phases roasts={picked} colourOf={colourOf} />
            <section className="card" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={h2Style}>Roast milestones</h2>
              <div style={{ overflowX: "auto" }}>
                <table aria-label="Roast milestones" style={{ width: "100%", minWidth: 820, borderCollapse: "collapse" }}>
                  <thead><tr>{["Roast", "Profile", "Charge", "Turning point", "Dry end", "First crack", "Drop", "Development"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                  <tbody>{picked.map((r) => {
                    const at = (key: Moment["key"]) => momentsOf(r).find((m) => m.key === key);
                    const phases = phasesOf(r);
                    return (
                      <tr key={r.id} style={{ borderBottom: "1px solid var(--line)" }}>
                        <td className="td" style={{ fontWeight: 600 }}>
                          <span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, borderRadius: 999, background: colourOf(r), marginRight: 8 }} />
                          {r.number}
                        </td>
                        <td className="td">{profileOf(r) ?? BLANK}</td>
                        <td className="td">{r.chargeC === null ? BLANK : `${r.chargeC} °C`}</td>
                        <td className="td">{momentText(at("TP"))}</td>
                        <td className="td">{at("DRY_END") ? momentText(at("DRY_END")) : <span style={{ color: "var(--muted)" }}>No dry end</span>}</td>
                        <td className="td">{momentText(at("FC"))}</td>
                        <td className="td">{momentText(at("DROP"))}</td>
                        <td className="td">{phases ? `${clockText(phases.drop - phases.firstCrack)} · ${phases.developmentPct}%` : BLANK}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            </section>
            <CuppingTable roasts={picked} colourOf={colourOf} />
          </>}
        </div>
      )}
    </>
  );
}

/** What each compared roast cupped as, to read against its milestones above. */
function CuppingTable({ roasts, colourOf }: { roasts: readonly RoastSummary[]; colourOf: (r: RoastSummary) => string }) {
  const wrap: CSSProperties = { whiteSpace: "normal", verticalAlign: "top", paddingTop: 14, paddingBottom: 14, height: "auto" };
  return (
    <section className="card" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={h2Style}>Cupping</h2>
      <div style={{ overflowX: "auto" }}>
        <table aria-label="Cupping" style={{ width: "100%", minWidth: 960, borderCollapse: "collapse" }}>
          <thead><tr>{["Roast", "Score", "Rested", "Roast level", "Notes", "Overall impression", "Next roast"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>{roasts.map((r) => {
            const rest = restDays(r.roastDate, r.cuppedOn);
            return (
              <tr key={r.id} style={{ borderBottom: "1px solid var(--line)" }}>
                <td className="td" style={{ ...wrap, fontWeight: 600, whiteSpace: "nowrap" }}>
                  <span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, borderRadius: 999, background: colourOf(r), marginRight: 8 }} />
                  {r.number}
                </td>
                {r.score === null ? (
                  <td className="td" colSpan={6} style={{ ...wrap, color: "var(--muted)" }}>
                    Not cupped yet{" "}
                    <Link to="/cupping/new" search={{ roast: r.id }} style={{ marginLeft: 8, textDecoration: "underline" }}>Cup it</Link>
                  </td>
                ) : (
                  <>
                    <td className="td" style={{ ...wrap, fontWeight: 600 }}>{scoreText(r.score)}</td>
                    <td className="td" style={{ ...wrap, whiteSpace: "nowrap" }}>{rest === null ? BLANK : `${rest} d`}</td>
                    <td className="td" style={{ ...wrap, whiteSpace: "nowrap" }}>{roastLevelText(r.verdict)}</td>
                    <td className="td" style={{ ...wrap, minWidth: 160 }}>{r.tastingNotes.length === 0 ? BLANK : r.tastingNotes.map((n) => n.word).join(", ")}</td>
                    <td className="td" style={{ ...wrap, minWidth: 200 }}>{r.impression ?? BLANK}</td>
                    <td className="td" style={{ ...wrap, minWidth: 160 }}>{r.nextRoast?.trim() || BLANK}</td>
                  </>
                )}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </section>
  );
}

const W = 960, H = 390, LEFT = 52, RIGHT = 84, TOP = 30, BOTTOM = 40;

/** BT at each recorded moment, joined by straight lines: the curve between moments isn't recorded. */
function MomentsChart({ roasts, colourOf }: { roasts: readonly RoastSummary[]; colourOf: (r: RoastSummary) => string }) {
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const lines = roasts.map((r) => ({ roast: r, points: momentsOf(r, true).filter((m): m is Moment & { c: number } => m.c !== null) }));
  const all = lines.flatMap((l) => l.points);
  const tMax = Math.max(600, Math.ceil(Math.max(...all.map((p) => p.seconds)) / 60) * 60 + 30);
  const cMin = Math.floor(Math.min(...all.map((p) => p.c)) / 20) * 20;
  const cMax = Math.ceil(Math.max(...all.map((p) => p.c)) / 20) * 20;
  const x = (s: number) => LEFT + (s / tMax) * (W - LEFT - RIGHT);
  const y = (c: number) => TOP + (1 - (c - cMin) / Math.max(1, cMax - cMin)) * (H - TOP - BOTTOM);
  const minutes = Array.from({ length: Math.floor(tMax / 60) + 1 }, (_, i) => i);
  const temps = Array.from({ length: (cMax - cMin) / 20 + 1 }, (_, i) => cMin + i * 20);
  // Names in a column at the right edge, level with each line's last dot and nudged apart.
  const ends = lines.filter((l) => l.points.length > 0).map((l) => ({ roast: l.roast, last: l.points.at(-1)!, ty: y(l.points.at(-1)!.c) }))
    .sort((a, b) => a.ty - b.ty);
  ends.forEach((e, i) => { if (i > 0) e.ty = Math.max(e.ty, ends[i - 1]!.ty + 15); });

  return (
    <section className="card" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 10, position: "relative" }}>
      <h2 style={h2Style}>BT at each roast milestone</h2>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}>
        {roasts.map((r) => <span key={r.id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, height: 3, background: colourOf(r) }} />{r.number}{profileOf(r) ? ` · ${profileOf(r)}` : ""}
        </span>)}
      </div>
      <div style={{ overflowX: "auto", position: "relative" }}>
        <svg role="img" aria-label="BT at each roast milestone" viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", minWidth: 640, display: "block" }}
          onMouseLeave={() => setHover(null)}>
          {temps.map((c) => <g key={c}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(c)} y2={y(c)} stroke="var(--line)" strokeWidth={1} />
            <text x={LEFT - 8} y={y(c) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{c}</text>
          </g>)}
          {minutes.map((m) => <text key={m} x={x(m * 60)} y={H - BOTTOM + 18} textAnchor="middle" fontSize={11} fill="var(--muted)">{m}:00</text>)}
          <text x={LEFT - 8} y={TOP - 16} textAnchor="end" fontSize={11} fill="var(--muted)">°C</text>
          {lines.map(({ roast, points }) => <g key={roast.id}>
            <polyline points={points.map((p) => `${x(p.seconds)},${y(p.c)}`).join(" ")} fill="none" stroke={colourOf(roast)} strokeWidth={2} strokeLinejoin="round" />
            {points.map((p) => {
              const text = `${roast.number} · ${p.label} ${clockText(p.seconds)} · ${p.c} °C`;
              return <g key={p.key} onMouseEnter={() => setHover({ x: x(p.seconds), y: y(p.c), text })}>
                <circle cx={x(p.seconds)} cy={y(p.c)} r={12} fill="transparent" />
                <circle cx={x(p.seconds)} cy={y(p.c)} r={5} fill={colourOf(roast)} stroke="var(--paper)" strokeWidth={2}><title>{text}</title></circle>
              </g>;
            })}
          </g>)}
          {ends.map((e) => <g key={e.roast.id}>
            <circle cx={W - RIGHT + 12} cy={e.ty} r={4} fill={colourOf(e.roast)} />
            <text x={W - RIGHT + 20} y={e.ty + 4} fontSize={12} fontWeight={600} fill="var(--ink-text)">{e.roast.number}</text>
          </g>)}
        </svg>
        {hover && <div role="tooltip" style={{
          position: "absolute", left: `${(hover.x / W) * 100}%`, top: `${(hover.y / H) * 100}%`, transform: "translate(-50%, calc(-100% - 12px))",
          background: "var(--ink)", color: "var(--paper)", padding: "6px 10px", fontSize: 12, whiteSpace: "nowrap", pointerEvents: "none", borderRadius: 3,
        }}>{hover.text}</div>}
      </div>
      <p style={mutedText}>Dots are charge, turning point, dry end, first crack and drop. Lines between dots are straight because the curve between them isn't recorded.</p>
    </section>
  );
}

function Phases({ roasts, colourOf }: { roasts: readonly RoastSummary[]; colourOf: (r: RoastSummary) => string }) {
  const rows = roasts.map((r) => ({ roast: r, phases: phasesOf(r, true) }));
  const tMax = Math.max(600, ...rows.map((row) => (row.phases ? Math.ceil(row.phases.drop / 60) * 60 : 0)));
  const pc = (s: number) => `${(100 * s) / tMax}%`;
  return (
    <section className="card" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={h2Style}>Phases</h2>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}>
        {([["Drying", "var(--phase-drying)"], ["Maillard", "var(--phase-maillard)"], ["Development", "var(--phase-development)"]] as const).map(([name, colour]) =>
          <span key={name} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span aria-hidden="true" style={{ width: 12, height: 12, background: colour }} />{name}</span>)}
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span aria-hidden="true" className="hatch" style={{ width: 12, height: 12 }} />No dry end recorded</span>
      </div>
      {rows.map(({ roast, phases }) => (
        <div key={roast.id} style={{ display: "grid", gridTemplateColumns: "88px minmax(0, 1fr) auto", gap: 12, alignItems: "center", fontSize: 13 }}>
          <span style={{ fontWeight: 600 }}><span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, borderRadius: 999, background: colourOf(roast), marginRight: 8 }} />{roast.number}</span>
          <div style={{ position: "relative", height: 18 }}>
            {phases && <>
              {phases.dryEnd === null
                ? <span className="hatch" title={`Charge to first crack ${clockText(phases.firstCrack)}, no dry end recorded`} style={{ ...bar, left: 0, width: pc(phases.firstCrack) }} />
                : <>
                    <span title={`Drying 0:00–${clockText(phases.dryEnd)}`} style={{ ...bar, left: 0, width: pc(phases.dryEnd), background: "var(--phase-drying)" }} />
                    <span title={`Maillard ${clockText(phases.dryEnd)}–${clockText(phases.firstCrack)}`} style={{ ...bar, left: pc(phases.dryEnd), width: pc(phases.firstCrack - phases.dryEnd), background: "var(--phase-maillard)" }} />
                  </>}
              <span title={`Development ${clockText(phases.drop - phases.firstCrack)} (${phases.developmentPct}%)`}
                style={{ ...bar, left: pc(phases.firstCrack), width: pc(phases.drop - phases.firstCrack), background: "var(--phase-development)" }} />
            </>}
          </div>
          <span style={{ color: "var(--muted)" }}>{phases ? `FC ${clockText(phases.firstCrack)} · drop ${clockText(phases.drop)}` : "No first crack"}</span>
        </div>
      ))}
    </section>
  );
}

function Missing({ roasts }: { roasts: readonly RoastSummary[] }) {
  const lacking = roasts.map((r) => ({ roast: r, missing: missingOf(r) })).filter((row) => row.missing.length > 0);
  return (
    <section id="panel-missing" role="tabpanel" aria-labelledby="tab-missing" className="card" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      <p style={mutedText}>{lacking.length === 0 ? "Every roast here has all its numbers." : `${lacking.length} of ${roasts.length} roasts are missing a number. Add them from the roast's Edit page.`}</p>
      {lacking.length > 0 && <div style={{ overflowX: "auto" }}>
        <table aria-label="Missing numbers" style={{ width: "100%", minWidth: 640, borderCollapse: "collapse" }}>
          <thead><tr>{["Roast", "Date", "Coffee", "Missing", ""].map((h, i) => <th key={i} className="th">{h}</th>)}</tr></thead>
          <tbody>{lacking.map(({ roast, missing }) => (
            <tr key={roast.id} style={{ borderBottom: "1px solid var(--line)" }}>
              <td className="td" style={{ fontWeight: 600 }}>{roast.number}</td>
              <td className="td">{formatDay(roast.roastDate)}</td>
              <td className="td">{roast.lotTitle}</td>
              <td className="td" style={{ whiteSpace: "normal" }}>{missing.join(" · ")}</td>
              <td className="td"><Link to="/roasts/$roastId/record" params={{ roastId: roast.id }}>Edit {roast.number}</Link></td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
    </section>
  );
}

const h2Style: CSSProperties = { margin: 0, fontSize: 18, fontWeight: 600 };
const mutedText: CSSProperties = { margin: 0, fontSize: 13, color: "var(--muted)" };
const fieldStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 6, flex: "1 1 160px", minWidth: 0 };
const stickyHead: CSSProperties = { position: "sticky", top: 0, background: "var(--paper)" };
const bar: CSSProperties = { position: "absolute", top: 0, bottom: 0, borderRight: "2px solid var(--paper)" };
