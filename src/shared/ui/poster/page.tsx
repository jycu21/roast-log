import type { CSSProperties, ReactNode } from "react";

/** The title block: 64px title on the paper, a 1.5px ink rule under it. */
export function PageBand({
  title,
  note,
  above,
  below,
  status,
  actions,
  gap = 12,
}: {
  title: ReactNode;
  note?: ReactNode;
  above?: ReactNode;
  /** A label line under the title. */
  below?: ReactNode;
  /** Quiet inline status sitting beside the actions in the band. */
  status?: ReactNode;
  actions?: ReactNode;
  /** Space between the lines of the title block; the designs use 12, Add lot 10 and the log 8. */
  gap?: number;
}) {
  return (
    <section
      className="band"
      style={{
        borderBottom: "1.5px solid var(--ink)",
        padding: "4px 0 22px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 20,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap }}>
        {above}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: "4px 18px" }}>
          <h1 style={{ margin: 0, fontSize: 64, lineHeight: 0.9, fontWeight: 500, letterSpacing: "-.045em" }}>{title}</h1>
          {note === undefined ? null : <span className="lbl" style={{ paddingTop: 8 }}>{note}</span>}
        </div>
        {below === undefined ? null : <span className="lbl">{below}</span>}
      </div>
      {status === undefined ? null : (
        <div style={{ marginLeft: "auto", paddingBottom: 14, display: "flex", alignItems: "center" }}>{status}</div>
      )}
      {actions === undefined ? null : (
        <div className="band-actions" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>{actions}</div>
      )}
    </section>
  );
}

export const h2Style: CSSProperties = { margin: 0, fontSize: 26, fontWeight: 500, letterSpacing: "-.02em" };

export const helperStyle: CSSProperties = { margin: 0, fontSize: 13, color: "var(--muted)" };

export const errorStyle: CSSProperties = { margin: 0, fontSize: 13, color: "var(--error)" };

/** A failed load, said plainly, with a way to try again. */
export function LoadFailed({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="card" role="alert" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
      <p style={errorStyle}>{error.message}</p>
      <button type="button" className="btn2" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
