import { useState, type CSSProperties } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { RoastRecord, RoastSummary, Roaster } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { LoadFailed, PageBand, errorStyle, h2Style } from "../../../shared/ui/poster/page";
import { formatClock, whyLine } from "../../../entities/run-sheet/run-sheet";
import { columnsOf } from "../../../entities/run-sheet/run-sheet-table";
import { dtr, restDays, weightLoss } from "../../../entities/roast-log/maths";
import { BLANK, clockText, formatDay, lossText, percentText, scoreText } from "../../../entities/roast-log/display";
import { chartEnd, cuppedLine, deviations, nextTimeLine, phaseLabel, phases, settingAt, settingSteps, tastingChips } from "../lib/roast";
import { DeleteRoast } from "../../../shared/ui/poster/delete-roast";
import { SettingsChart } from "./settings-chart";

const load = (roastId: string) => async () => {
  const roast = await api.roastRecord(roastId);
  const lotRoasts = await api.roastRecords({ lotId: roast.lotId });
  return { roast, lotRoasts };
};

const PHASE_COLOUR = { Drying: "var(--phase-drying)", Maillard: "var(--phase-maillard)", Dev: "var(--phase-development)" } as const;
const muted: CSSProperties = { fontSize: 13, color: "var(--muted)" };

export const roastResource = (roastId: string) =>
  ({ key: `roast:${roastId}`, load: load(roastId) }) satisfies ResourceSpec<unknown>;

export function RoastPage({ roastId }: { roastId: string }) {
  const spec = roastResource(roastId);
  const { resource, reload, replace } = useResource(spec.load, spec.key);
  const { roasters } = useCurrentRoaster();
  if (resource.state === "loading" || roasters.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  if (roasters.state === "failed") return null;
  const roaster = roasters.data.find((r) => r.id === resource.data.roast.roasterId) ?? null;
  return (
    <RoastView
      key={roastId}
      roast={resource.data.roast}
      lotRoasts={resource.data.lotRoasts}
      roaster={roaster}
      onSaved={(roast) => replace({ ...resource.data, roast })}
    />
  );
}

function RoastView({
  roast,
  lotRoasts,
  roaster,
  onSaved,
}: {
  roast: RoastRecord;
  lotRoasts: readonly RoastSummary[];
  roaster: Roaster | null;
  onSaved: (roast: RoastRecord) => void;
}) {
  const controls = roaster?.controls ?? [];
  const columns = columnsOf(controls);
  const [nextRoast, setNextRoast] = useState(roast.nextRoast ?? "");
  const [picked, setPicked] = useState<number | null>(null);
  const [queued, setQueued] = useState<Record<string, string>>({});
  const [compared, setCompared] = useState<Record<string, RoastRecord>>({});
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const run = async (work: () => Promise<RoastRecord>) => {
    try {
      setError(null);
      onSaved(await work());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const saveNext = (text: string) => {
    setNextRoast(text);
    void run(() => api.saveNextRoast(roast.id, text));
  };

  const pick = (seconds: number) => {
    setPicked(seconds);
    setQueued(Object.fromEntries(controls.map((c) => {
      const value = settingAt(settingSteps(roast.rows, c.id, roast.firstCrackSeconds), seconds);
      return [c.id, value === null ? "" : String(value)];
    })));
  };

  const addToNext = () => {
    if (picked === null) return;
    const line = nextTimeLine(picked, controls.map((c) => {
      const value = Number(queued[c.id]);
      return { label: c.name, value: queued[c.id]?.trim() && Number.isFinite(value) ? value : null };
    }));
    saveNext(nextRoast.trim() === "" ? line : `${nextRoast.trimEnd()}\n${line}`);
  };

  const toggleCompare = async (other: RoastSummary, on: boolean) => {
    if (!on) return setCompared(({ [other.id]: _gone, ...rest }) => rest);
    const record = await api.roastRecord(other.id);
    setCompared((current) => ({ ...current, [other.id]: record }));
  };

  const cupping = roast.cupping;
  const loss = weightLoss(roast.chargeGrams, roast.roastedGrams);
  const parts = phases(roast.dryEndSeconds, roast.firstCrackSeconds, roast.dropSeconds);
  const changes = deviations(roast, columns);
  const planned = roast.sourceKind === null || roast.sourceKind === "BLANK" ? null : roast.sourceRows;
  const end = chartEnd([roast.dropSeconds, ...Object.values(compared).map((r) => r.dropSeconds)]);
  const sameBatch = lotRoasts.filter((r) => r.roasterId === roast.roasterId && r.chargeGrams === roast.chargeGrams);
  const planSearch = { lotId: roast.lotId, ...(roast.chargeGrams === null ? {} : { grams: roast.chargeGrams }), ...(roast.roasterId === null ? {} : { roasterId: roast.roasterId }) };
  const profileButton = (primary: boolean) => (
    <button type="button" className={primary ? "btn" : "btn2"} disabled={roast.savedAsProfile} style={primary ? { alignSelf: "flex-start" } : undefined}
      onClick={() => void run(() => api.saveAsProfile(roast.id))}>
      {roast.savedAsProfile ? "Saved as profile" : "Save as profile"}
    </button>
  );

  return (
    <>
      <PageBand
        above={<Link to="/" className="lbl">Roast log /</Link>}
        title={roast.number}
        below={[roast.lotTitle, roast.roasterName, roast.chargeGrams === null ? null : `${roast.chargeGrams} g`, formatDay(roast.roastDate)].filter(Boolean).join(" · ")}
        actions={
          <>
            {profileButton(false)}
            <Link to="/plans/new" search={planSearch} className="btn">Plan next roast</Link>
          </>
        }
      />
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}

      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "stretch" }}>
        <div style={{ flex: "3 1 520px", minWidth: 0, background: "var(--card)", padding: 14, boxSizing: "border-box" }}>
          {roast.photoId === null ? (
            <div style={{ aspectRatio: "4 / 3", background: "var(--line-soft)", display: "flex", alignItems: "center", justifyContent: "center", ...muted }}>
              <Link to="/roasts/$roastId/record" params={{ roastId: roast.id }}>Photo of the Kaleido screen at drop</Link>
            </div>
          ) : (
            <img src={`/api/attachments/${encodeURIComponent(roast.photoId)}/content`} alt="Photo of the Kaleido screen at drop"
              style={{ display: "block", width: "100%", aspectRatio: "4 / 3", objectFit: "cover" }} />
          )}
        </div>
        <div style={{ flex: "2 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="grain" style={{ background: "var(--green-light)", color: "var(--ink)", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 20, fontWeight: 600 }}>TASTING NOTES</span>
                <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".05em" }}>
                  {cupping === null ? "NOT CUPPED YET" : cuppedLine(cupping.cuppedOn, restDays(roast.roastDate, cupping.cuppedOn)).toUpperCase()}
                </span>
              </div>
              <Link to="/cupping/new" search={{ roast: roast.id }}
                style={{ color: "var(--ink)", fontSize: 13, fontWeight: 500, borderBottom: "1px solid rgba(22,21,18,.45)" }}>
                Open cupping
              </Link>
            </div>
            {cupping === null ? null : (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
                  <span style={{ fontSize: 96, lineHeight: 0.8, fontWeight: 500, letterSpacing: "-.05em" }}>{scoreText(cupping.score)}</span>
                  <span style={{ fontSize: 12, fontWeight: 500, letterSpacing: ".05em", textAlign: "right" }}>SCA<br />SCORE</span>
                </div>
                {cupping.overallImpression.trim() === "" ? null : (
                  <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, fontWeight: 500 }}>{cupping.overallImpression}</p>
                )}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {tastingChips(cupping).map((chip) => (
                    <span key={chip} style={{ padding: "6px 12px", border: "1px solid rgba(22,21,18,.45)", borderRadius: 999, fontSize: 12 }}>{chip}</span>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="card" style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 14 }}>
            <span className="lbl" style={{ gridColumn: "span 3" }}>Results</span>
            <Result label="Weight loss" value={lossText(loss)}
              note={roast.chargeGrams === null || roast.roastedGrams === null ? null : `${roast.chargeGrams} → ${roast.roastedGrams} g`} />
            <Result label="Drop temp" value={roast.dropTempC === null ? BLANK : `${roast.dropTempC} °C`} note={null} />
            <Result label="Agtron" value={`${roast.colour.bean ?? BLANK} / ${roast.colour.ground ?? BLANK}`} note="bean / ground" />
          </div>
        </div>
      </section>

      {controls.length === 0 ? null : (
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
            <h2 style={h2Style}>Machine settings over time</h2>
            <div style={{ display: "flex", gap: 16, alignItems: "center", ...muted }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeWidth="2.5" /></svg>As roasted
              </span>
              {planned === null ? null : (
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <svg width="22" height="6" aria-hidden="true"><path d="M0 3H22" stroke="#17160F" strokeWidth="1.5" strokeDasharray="4 3" /></svg>Planned (deviations only)
                </span>
              )}
            </div>
          </div>
          {/* Below 640 px the chart's labels get too small to read, so it scrolls sideways instead, like the tables. */}
          <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: 640, display: "flex", flexDirection: "column", gap: 16 }}>
          {parts.length === 0 ? null : (
            <div style={{ display: "flex", height: 30, borderRadius: 2, overflow: "hidden", fontSize: 12, fontWeight: 500 }}>
              {parts.map((phase) => (
                <div key={phase.name} style={{ width: `${phase.share * 100}%`, background: PHASE_COLOUR[phase.name], display: "flex", alignItems: "center",
                  ...(phase.name === "Dev" ? { padding: "0 8px", color: "var(--ink)", whiteSpace: "nowrap" } : { padding: "0 10px" }) }}>
                  {phaseLabel(phase)}
                </div>
              ))}
            </div>
          )}
          <SettingsChart
            controls={controls}
            roast={roast}
            planned={planned}
            compared={Object.values(compared)}
            milestones={roast}
            end={end}
            picked={picked}
            onPick={pick}
          />
          </div>
          </div>
          <div style={{ background: "#F1F0EA", padding: "14px 16px", display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginRight: 8 }}>
              <span className="lbl">Next time at</span>
              <span style={{ fontSize: 26, fontWeight: 500, color: "var(--ink)" }}>{picked === null ? BLANK : formatClock(picked)}</span>
            </div>
            {controls.map((control) => (
              <label key={control.id} style={{ display: "flex", flexDirection: "column", gap: 6, width: 90 }}>
                <span className="lbl">{control.unit === "" || control.unit === "level" ? control.name : `${control.name} ${control.unit}`}</span>
                <input className="in" inputMode="decimal" disabled={picked === null} value={queued[control.id] ?? ""}
                  onChange={(event) => setQueued((current) => ({ ...current, [control.id]: event.target.value }))} />
              </label>
            ))}
            <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn2" style={{ height: 44 }} disabled={picked === null} onClick={addToNext}>Add to next roast</button>
              <Link to="/plans/new" search={planSearch} className="btn" style={{ height: 44 }}>Open as a plan</Link>
            </div>
          </div>
          <p style={{ margin: 0, ...muted }}>
            Click any point on the chart to queue a change for next time. Each square is 30 s wide, with a darker line every minute. Heat squares are 10 %. Air and Drum squares are one step.
          </p>
        </section>
      )}

      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "stretch" }}>
        <div className="card" style={{ flex: "3 1 480px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Plan deviations <sup style={{ fontSize: 12 }}>{changes.length}</sup></h2>
          {changes.map((change, index) => (
            <div key={index} style={{ display: "flex", gap: 14, padding: "12px 0", borderTop: "1px solid var(--line)" }}>
              <span style={{ flexShrink: 0, width: 64, fontWeight: 600 }}>{change.time}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontWeight: 500 }}><span className="chg" style={{ padding: "1px 6px", borderRadius: 2 }}>{change.line}</span></span>
                {change.why.trim() === "" ? null : <span style={{ fontSize: 14, color: "var(--muted)" }}>{whyLine(change.why)}</span>}
              </div>
            </div>
          ))}
        </div>
        <div className="grain" style={{ flex: "2 1 320px", minWidth: 0, background: "var(--lime-soft)", padding: 22, display: "flex", flexDirection: "column", gap: 12, boxSizing: "border-box" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 22, fontWeight: 500 }}>Next roast</span>
            <textarea className="in" value={nextRoast} onChange={(event) => setNextRoast(event.target.value)}
              onBlur={() => { if (nextRoast !== (roast.nextRoast ?? "")) saveNext(nextRoast); }}
              style={{ height: 96, padding: 12, resize: "vertical", lineHeight: 1.5, background: "#F3F5DE" }} />
          </label>
          {profileButton(true)}
        </div>
      </section>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
          <h2 style={h2Style}>This lot</h2>
          <span style={{ fontSize: 14, color: "var(--muted)" }}>
            Showing {[roast.roasterName, roast.chargeGrams === null ? null : `${roast.chargeGrams} g`].filter(Boolean).join(" · ")} roasts. Select roasts to compare.
          </span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 680, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th className="th" style={{ width: 44 }}><span className="vh">Compare</span></th>
                {["Roast", "Charge", "FC", "Drop", "DTR", "Loss", "SCA", "Rested"].map((h) => <th key={h} className="th">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {sameBatch.map((other, index) => {
                const self = other.id === roast.id;
                const rest = restDays(other.roastDate, other.cuppedOn);
                return (
                  <tr key={other.id} style={self ? { backgroundColor: "var(--green-light)", color: "var(--ink)" } : index < sameBatch.length - 1 ? { borderBottom: "1px solid var(--line)" } : undefined}>
                    <td className="td">
                      <input type="checkbox" aria-label={`Compare ${other.number}`} checked={self || other.id in compared} aria-disabled={self || undefined}
                        onChange={(event) => { if (!self) void toggleCompare(other, event.target.checked); }}
                        style={{ width: 18, height: 18, accentColor: self ? "var(--ink-text)" : "var(--green-light)" }} />
                    </td>
                    <td className="td" style={{ fontWeight: 600 }}>
                      {self ? `${other.number} · this` : <Link to="/roasts/$roastId" params={{ roastId: other.id }}>{other.number}</Link>}
                    </td>
                    <td className="td">{other.chargeC ?? BLANK}</td>
                    <td className="td">{clockText(other.firstCrackSeconds)}</td>
                    <td className="td">{clockText(other.dropSeconds)}</td>
                    <td className="td">{percentText(dtr(other.firstCrackSeconds, other.dropSeconds))}</td>
                    <td className="td">{lossText(weightLoss(other.chargeGrams, other.roastedGrams))}</td>
                    <td className="td" style={other.score === null ? undefined : { fontWeight: 600 }}>{scoreText(other.score)}</td>
                    <td className="td">{rest === null ? BLANK : `${rest} d`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p style={{ margin: 0, ...muted }}>One cupping per roast. Scores can move 1–2 points between sessions, so treat small gaps as noise.</p>
      </section>

      <DeleteRoast roast={roast} lotTitle={roast.lotTitle} onDeleted={() => void navigate({ to: "/" })} />
    </>
  );
}

function Result({ label, value, note }: { label: string; value: string; note: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontSize: 13, color: "var(--muted)" }}>{label}</span>
      <span style={{ fontSize: 26, fontWeight: 500 }}>{value}</span>
      {note === null ? null : <span style={{ fontSize: 12, color: "var(--muted)" }}>{note}</span>}
    </div>
  );
}
