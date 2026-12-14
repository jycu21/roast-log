import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** A small dialog over the plan page. The page behind it cannot be reached until it closes. */
export function PlanDialog({ title, close, children, role = "dialog", kicker }: {
  title: string; close: () => void; children: ReactNode; role?: "dialog" | "alertdialog"; kicker?: ReactNode;
}) {
  const titleId = useId();
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const wasInert = root.inert;
    root.inert = true;
    return () => { root.inert = wasInert; };
  }, []);
  return createPortal(
    <div className="plan-dialog-back" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="plan-dialog" role={role} aria-modal="true" aria-labelledby={titleId}
        onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
        <div className="plan-dialog-head"><h2 id={titleId}>{title}</h2>{kicker}</div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export interface Confirm {
  title: string;
  body: string;
  yes: string;
  act: () => void;
}

/** Asks before a choice replaces work. Keeping the edits is the safe default. */
export function ConfirmDialog({ confirm, close }: { confirm: Confirm; close: () => void }) {
  return (
    <PlanDialog title={confirm.title} close={close} role="alertdialog">
      <p className="plan-dialog-note">{confirm.body}</p>
      <div className="plan-dialog-actions">
        <button type="button" className="btn2" autoFocus onClick={close}>Keep my edits</button>
        <button type="button" className="btn" onClick={() => { close(); confirm.act(); }}>{confirm.yes}</button>
      </div>
    </PlanDialog>
  );
}
