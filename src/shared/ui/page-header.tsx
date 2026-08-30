import type { ReactNode } from "react";

/**
 * The topline every section opens with: eyebrow, oversized title, and one
 * right-hand slot for the page's actions.
 *
 * Shared because all four sections use it and the title is the loudest thing on
 * the page — the moment two of them disagree by a pixel the grid reads as
 * broken. The rule under it is ink and full width: it is the line the page
 * hangs from, not a separator between two pieces of content.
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
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4 rule-b-ink pb-6">
      <div>
        <span className="block text-10 font-bold tracking-eyebrow uppercase text-muted">
          {eyebrow}
        </span>
        <h1 className="mt-3 text-32 leading-none font-bold tracking-hero sm:text-39">
          {title}
        </h1>
      </div>
      {children ? (
        <div className="flex items-center gap-2.5">{children}</div>
      ) : null}
    </header>
  );
}
