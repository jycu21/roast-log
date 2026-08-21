import type { ReactNode } from "react";

/**
 * The masthead every tab opens with: brass eyebrow, oversized title, and one
 * right-hand slot for a count or the page's primary action.
 *
 * Shared because all four tabs use it and the title is the loudest thing on
 * the page — the moment two of them disagree by a pixel the grid reads as
 * broken. The design pins both frames: 56px on desktop, 34px on the 390px
 * mobile frame, with the right-hand slot on the SAME row at both sizes.
 */
export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="grid grid-cols-[1fr_auto] items-end gap-4 rule-b-heavy px-6 pt-8 pb-6 sm:gap-6 sm:px-10 sm:pt-9">
      <div className="flex flex-col gap-2.5">
        <span className="text-11 font-semibold tracking-caps-xl uppercase text-brass">
          {eyebrow}
        </span>
        <h1 className="text-34 leading-[0.9] font-bold tracking-display sm:text-56">
          {title}
        </h1>
      </div>
      {children}
    </header>
  );
}
