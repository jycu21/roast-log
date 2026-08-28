/**
 * One of Roast Detail's four sections: PLAN, WHAT HAPPENED, CUP, NEXT.
 *
 * The four are the page's organising idea, so they get one heading treatment
 * and it lives in one place. Anything competing with them visually is a
 * subsection and must look like one.
 */
export function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="rule-t-heavy px-6 pt-4 pb-3 text-10 font-semibold tracking-caps-lg uppercase lg:pr-10 lg:pl-6.5">
      {children}
    </h3>
  );
}
