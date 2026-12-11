import type { CSSProperties, ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import type { Lot } from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { useCurrentRoaster } from "../../../shared/roaster/current-roaster";
import { RoasterChip } from "../../../shared/roaster/roaster-chip";
import { LoadFailed, PageBand, h2Style } from "../../../shared/ui/poster/page";
import { dtr, restDays } from "../../../entities/roast-log/maths";
import {
  BLANK,
  celsiusText,
  clockText,
  dayDotMonth,
  formatDay,
  gramsText,
  kgText,
  percentText,
  scoreText,
  shortDay,
} from "../../../entities/roast-log/display";
import { displayTitle } from "../lib/lot-form";
import { altitudeText, lotLine, planSourceLine, plannedLine, profileTiles } from "../lib/lot-page";

const load = (lotId: string) => async () => {
  const [lot, profiles, plans, roasts] = await Promise.all([
    api.greenLot(lotId),
    api.lotProfiles(lotId),
    api.openPlans(lotId),
    api.roastRecords({ lotId }),
  ]);
  return { lot, profiles, plans, roasts };
};

const circle = (size: number, border: string): CSSProperties => ({
  width: size, height: size, border: `1.5px solid ${border}`, borderRadius: "50%", display: "flex",
  alignItems: "center", justifyContent: "center", fontWeight: 500, flexShrink: 0,
});

const statLabel: CSSProperties = { fontSize: 14, fontWeight: 500 };
const statValue: CSSProperties = { fontSize: 44, fontWeight: 500, letterSpacing: "-.03em" };
const statUnit: CSSProperties = { fontSize: 18 };
const muted = "#8A877E";

export const lotResource = (lotId: string) =>
  ({ key: `lot:${lotId}`, load: load(lotId) }) satisfies ResourceSpec<unknown>;

export function LotPage({ lotId }: { lotId: string }) {
  const spec = lotResource(lotId);
  const { resource, reload } = useResource(spec.load, spec.key);
  const { current } = useCurrentRoaster();

  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const { lot, profiles, plans, roasts } = resource.data;
  const title = displayTitle(lot);
  const tiles = current === null ? [] : profileTiles(current.sizes.map((s) => s.grams), profiles.filter((p) => p.roasterId === current.id));
  const plan = plans[0];

  return (
    <>
      <PageBand
        above={<Link to="/lots" className="lbl">Green lots /</Link>}
        title={
          <span style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
            {title}
            <span aria-hidden="true" style={{ ...circle(52, "var(--ink-text)"), fontSize: 22, letterSpacing: 0, lineHeight: "normal" }}>
              {lot.name.trim().charAt(0).toUpperCase()}
            </span>
          </span>
        }
        below={lotLine(lot)}
        actions={
          <>
            <Link to="/green-lots/$lotId/edit" params={{ lotId }} className="btn2">Edit lot</Link>
            <Link to="/plans/new" search={{ lotId }} className="btn2">Plan a roast</Link>
            <Link to="/record" search={{ lotId }} className="btn">Record roast</Link>
          </>
        }
      />

      <section style={{ background: "var(--lime-soft)", padding: "20px 24px 24px", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 24 }}>
        <Stat label="Density">
          {lot.densityGramsPerLitre === null ? <NotRecorded /> : <span style={statValue}>{lot.densityGramsPerLitre} <span style={statUnit}>g/L</span></span>}
        </Stat>
        <Stat label="Moisture">
          {lot.moisturePct === null ? <NotRecorded /> : <span style={statValue}>{lot.moisturePct} <span style={statUnit}>%</span></span>}
        </Stat>
        <StockStat lot={lot} />
      </section>

      <section className="card" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(max(120px,22%),1fr))", gap: "18px 24px" }}>
        <Fact label="Origin" value={lot.origin} />
        <Fact label="Region" value={lot.region} />
        <Fact label="Variety" value={lot.variety} />
        <Fact label="Process" value={lot.process} />
        <Fact label="Altitude" value={altitudeText(lot.altitudeMinM, lot.altitudeMaxM)} />
        <Fact label="Supplier" value={lot.supplier} />
        <Fact label="Crop year" value={lot.cropYear} />
        <Fact label="Received" value={lot.receivedDate === null ? null : formatDay(lot.receivedDate)} />
      </section>

      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "stretch" }}>
        <div className="card" style={{ flex: "3 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <h2 style={h2Style}>Saved profiles</h2>
            <RoasterChip />
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>One per batch size. Save a roast you want to repeat.</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12 }}>
            {tiles.map(({ grams, profile }) =>
              profile === null ? (
                <div key={grams} style={{ border: "1.5px dashed #9A978D", padding: 18, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14, color: "var(--muted)" }}>
                  <span style={{ fontSize: 32, fontWeight: 500 }}>{grams} g</span>
                  <span style={{ fontSize: 14 }}>No saved profile yet. Save one from any {grams} g roast.</span>
                </div>
              ) : (
                <div key={grams} className="grain" style={{ background: "var(--lime-soft)", color: "var(--ink)", padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                    <span style={{ fontSize: 32, fontWeight: 500, color: "var(--ink-text)" }}>{grams} g</span>
                    <span style={{ fontSize: 12, fontWeight: 500, letterSpacing: ".04em" }}>FROM {profile.roastNumber}</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8, fontSize: 13 }}>
                    <ProfileFact label="Charge" value={celsiusText(profile.chargeC)} />
                    <ProfileFact label="FC" value={clockText(profile.firstCrackSeconds)} />
                    <ProfileFact label="Drop" value={clockText(profile.dropSeconds)} />
                  </div>
                  <Link to="/plans/new" search={{ lotId, grams, roasterId: profile.roasterId }} className="btn" style={{ height: 44 }}>Use as plan</Link>
                </div>
              ),
            )}
          </div>
        </div>
        {plan === undefined ? null : (
          <div className="grain" style={{ flex: "2 1 340px", minWidth: 0, background: "#E3EBAE", color: "var(--ink)", padding: 20, display: "flex", flexDirection: "column", gap: 16, boxSizing: "border-box" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 20, fontWeight: 600 }}>PLANNED</span>
                <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".05em" }}>{planSourceLine(plan, roasts.find((r) => r.id === plan.sourceRoastId)?.number)}</span>
              </div>
              <span aria-label={`${plans.length} planned`} style={{ ...circle(48, "rgba(22,21,18,.45)"), fontSize: 18 }}>{plans.length}</span>
            </div>
            <div style={{ background: "#F6F6F2", color: "var(--ink-text)", padding: 18, display: "flex", flexDirection: "column", gap: 14, flex: 1 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                <span style={{ fontSize: 72, lineHeight: 0.85, fontWeight: 500, letterSpacing: "-.05em" }}>
                  {plan.plannedFor === null ? `${plan.grams} g` : dayDotMonth(plan.plannedFor)}
                </span>
                <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#17160F" strokeWidth="1.3" aria-hidden="true"><path d="M12 3v18M5 14l7 7 7-7" /></svg>
              </div>
              <span className="lbl">{plannedLine(plan)}</span>
              <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                <Link to="/plans/$planId" params={{ planId: plan.id }} className="btn2" style={{ flex: 1, height: 44 }}>Edit plan</Link>
                <Link to="/record" search={{ lotId }} className="btn" style={{ flex: 1, height: 44 }}>Record roast</Link>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 style={h2Style}>Roasts so far <sup style={{ fontSize: 13 }}>{roasts.length}</sup></h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 620, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["Roast", "Date", "Batch", "Charge", "FC", "Drop", "DTR", "SCA", "Rested"].map((h) => <th key={h} className="th">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {roasts.map((roast, index) => {
                const rest = restDays(roast.roastDate, roast.cuppedOn);
                return (
                  <tr key={roast.id} style={index < roasts.length - 1 ? { borderBottom: "1px solid #D3D1C8" } : undefined}>
                    <td className="td" style={{ fontWeight: 600 }}><Link to="/roasts/$roastId" params={{ roastId: roast.id }}>{roast.number}</Link></td>
                    <td className="td">{shortDay(roast.roastDate)}</td>
                    <td className="td">{gramsText(roast.chargeGrams)}</td>
                    <td className="td">{celsiusText(roast.chargeC)}</td>
                    <td className="td">{clockText(roast.firstCrackSeconds)}</td>
                    <td className="td">{clockText(roast.dropSeconds)}</td>
                    <td className="td">{percentText(dtr(roast.firstCrackSeconds, roast.dropSeconds))}</td>
                    <td className="td" style={roast.score === null ? undefined : { fontWeight: 600 }}>{scoreText(roast.score)}</td>
                    <td className="td">{rest === null ? BLANK : `${rest} d`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ borderTop: "1px solid var(--ink-text)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={statLabel}>{label}</span>
      {children}
    </div>
  );
}

function NotRecorded() {
  return <span style={{ ...statValue, fontSize: 18, color: muted }}>Not recorded</span>;
}

function StockStat({ lot }: { lot: Lot }) {
  if (lot.receivedGrams === null || lot.stockGrams === null)
    return <Stat label="Stock"><NotRecorded /></Stat>;
  const left = Math.max(0, lot.stockGrams);
  const share = lot.receivedGrams === 0 ? 0 : Math.min(1, left / lot.receivedGrams);
  return (
    <div style={{ borderTop: "1px solid var(--ink-text)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ ...statLabel, display: "flex", justifyContent: "space-between" }}>
        <span>Stock</span>
        <span>{kgText(left)} of {kgText(lot.receivedGrams)} kg</span>
      </div>
      <span style={statValue}>{kgText(left)} <span style={statUnit}>kg left</span></span>
      <div className="hatch" style={{ height: 14, display: "flex" }} aria-hidden="true">
        <div style={{ width: `${share * 100}%`, background: "var(--ink-text)", borderRight: share > 0 ? "4px solid var(--green)" : 0 }} />
      </div>
      <span style={{ fontSize: 12, color: "#2E3430" }}>
        {kgText(lot.receivedGrams)} kg received · {kgText(lot.receivedGrams - lot.stockGrams)} kg roasted
      </span>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span className="lbl">{label}</span>
      <span style={{ fontSize: 16, fontWeight: 500, ...(value === null ? { color: muted } : {}) }}>{value ?? "Not recorded"}</span>
    </div>
  );
}

function ProfileFact({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span>{label}</span>
      <span style={{ fontSize: 17, fontWeight: 500, color: "var(--ink-text)" }}>{value}</span>
    </div>
  );
}
