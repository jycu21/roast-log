import type { ReactNode } from "react";

/**
 * A ruled section: 2px ink rule, an eyebrow, an optional heading, and one
 * right-hand slot.
 *
 * The rule is the design's structural device — sections are separated by weight
 * rather than by boxes, which is what keeps a page of dense tables from reading
 * as a stack of cards. Shared because the moment two of them disagree by a
 * pixel the grid reads as broken.
 */
export function Section({
  eyebrow,
  title,
  action,
  children,
  className = "",
}: {
  eyebrow: string;
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      // Named so the section is a landmark a screen reader can jump to, and
      // so a test can scope to one section rather than to the whole page.
      aria-label={title ?? eyebrow}
      className={`mb-10 rule-t-heavy pt-3.5 ${className}`}
    >
      <div className="mb-5.5 flex items-start justify-between gap-4">
        <div>
          <span className="block text-10 font-bold tracking-eyebrow uppercase text-muted">
            {eyebrow}
          </span>
          {title ? (
            <h2 className="mt-2 text-21 font-bold tracking-heading">{title}</h2>
          ) : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
