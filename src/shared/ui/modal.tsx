import type { ReactNode } from "react";
import { useModalShell } from "./use-modal-shell";

/**
 * Modal shell for the routes that render over a list (§5).
 *
 * It takes an explicit `onDismiss` rather than calling `history.back()`: the
 * caller navigates to the parent route with the current search preserved, so
 * closing a modal never discards the filters underneath it.
 *
 * Content-sized, top-aligned and scrollable — a roast with a full cupping sheet
 * is taller than a phone, and vertically centring it would strand the header
 * off-screen.
 *
 * BELOW `sm` IT IS NOT A MODAL AT ALL. The design's mobile frame draws entry,
 * edit, cupping and the lot sheet as full PAGES: no backdrop inset, no border,
 * square to the viewport edges, filling the height. A card floating on a dimmed
 * ground is a desktop idiom that on a 390px screen just wastes the edges and
 * leaves a strip of unusable backdrop to mis-tap. The root shell hides the
 * bottom tab bar on exactly these routes for the same reason.
 */
export function Modal({
  onDismiss,
  labelledBy,
  width = "max-w-[780px]",
  children,
}: {
  onDismiss: () => void;
  labelledBy?: string;
  /** Design widths: 560 quick entry, 780 lot sheet, 900 roast details. */
  width?: string;
  children: ReactNode;
}) {
  useModalShell(onDismiss);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-paper p-0 sm:bg-[rgba(17,17,16,0.5)] sm:p-10"
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`flex min-h-full w-full flex-col bg-paper sm:min-h-0 sm:rule-heavy ${width}`}
      >
        {children}
      </div>
    </div>
  );
}

export function ModalHeader({
  eyebrow,
  title,
  titleId,
  onDismiss,
  dismissLabel = "Close",
}: {
  eyebrow: string;
  title: string;
  titleId?: string;
  onDismiss: () => void;
  dismissLabel?: string;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-end gap-5 rule-b-heavy px-6 pt-7 pb-5.5 sm:px-8">
      <div className="flex flex-col gap-2">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          {eyebrow}
        </span>
        <span
          id={titleId}
          className="text-30 leading-none font-bold tracking-title sm:text-38"
        >
          {title}
        </span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="cursor-pointer rule-ink bg-transparent px-5 py-3.5 text-11 font-semibold tracking-label-md uppercase hover:bg-signal"
      >
        {dismissLabel}
      </button>
    </div>
  );
}
