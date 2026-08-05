import type { ReactNode } from "react";

/**
 * The masthead every tab opens with: brass eyebrow, oversized title, and one
 * right-hand slot for a count or the page's primary action.
 *
 * Shared because all four tabs use it and the 56px/-0.035em title is the
 * loudest thing on the page — the moment two of them disagree by a pixel the
 * grid reads as broken.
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
    <header className="grid grid-cols-1 items-end gap-6 rule-b-heavy px-6 pt-8 pb-6 sm:grid-cols-[1fr_auto] sm:px-10 sm:pt-9">
      <div className="flex flex-col gap-2.5">
        <span className="text-11 font-semibold tracking-caps-xl uppercase text-brass">
          {eyebrow}
        </span>
        <h1 className="text-40 leading-[0.9] font-bold tracking-display sm:text-56">
          {title}
        </h1>
      </div>
      {children}
    </header>
  );
}
