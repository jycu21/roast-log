import {
  Link,
  Outlet,
  createRootRoute,
  useRouterState,
} from "@tanstack/react-router";
import { ShellStats } from "../features/roasts/components/shell-stats";
import { AppErrorBoundary } from "../shared/errors/app-error-boundary";
import { QuickEntryIntentProvider } from "../shared/nav/quick-entry-intent-provider";
import { RouteNotFound } from "../shared/ui/route-states";
import { RouteTransition } from "../shared/ui/route-transition";

/**
 * The persistent shell. Four tabs, four top-level routes — the design's own
 * organising concept, so nothing else belongs up here.
 *
 * The nav moves rather than collapsing. Above `lg` it is the top strip the
 * design draws; below `lg` it becomes the bottom tab bar of the mobile frame.
 * A hamburger would hide the app's entire structure behind a tap, and four
 * items fit across a 390px phone comfortably.
 */

/**
 * Routes that take over the screen on mobile, where the design hides the tab
 * bar (`showTabs`). These are the forms — entry, edit, cupping, lot — and the
 * reason is that each one has its own pinned action bar; two stacked bars at
 * the bottom of a phone is one too many, and the lower one wins the thumb.
 *
 * The roast DETAIL route is deliberately absent: the design keeps the tabs
 * there, because reading a roast is browsing, not a task you have to finish.
 */
const isFullScreenForm = (pathname: string): boolean =>
  /\/(edit|cupping)\/?$/.test(pathname) ||
  /^\/green-lots\/[^/]+\/?$/.test(pathname);

const TABS = [
  { to: "/worklist", label: "Todo" },
  { to: "/roasts", label: "Roast log" },
  { to: "/green-lots", label: "Green lots" },
  { to: "/roasters", label: "Roasters" },
] as const;

export const Route = createRootRoute({
  component: RootShell,
  errorComponent: ({ error, reset }) => (
    <AppErrorBoundary error={error} reset={reset} />
  ),
  notFoundComponent: () => (
    <RouteNotFound
      title="No such page."
      detail="The four tabs above are the whole application."
    />
  ),
});

function RootShell() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const showTabs = !isFullScreenForm(pathname);

  return (
    <QuickEntryIntentProvider>
      <div className="min-h-screen bg-paper text-ink">
        {/* Top strip: desktop only. */}
        <nav className="hidden items-stretch overflow-x-auto rule-b-heavy bg-paper lg:flex">
          {TABS.map((tab) => (
            <Link
              key={tab.to}
              to={tab.to}
              className="shrink-0 cursor-pointer rule-r-soft px-6 py-4 text-11 font-semibold tracking-caps whitespace-nowrap uppercase text-muted hover:bg-signal hover:text-ink sm:px-[34px]"
              activeProps={{ className: "bg-ink text-paper" }}
            >
              {tab.label}
            </Link>
          ))}
          <span className="flex-1" />
          <div className="hidden items-center py-4 pr-10 pl-6 md:flex">
            <ShellStats />
          </div>
        </nav>

        {/* The bar is fixed, so the page needs room to scroll clear of it.
            `relative` is the transition panel's containing block: the curtain
            covers the routed page and nothing else, so both navs stay visible
            and clickable while a section loads. */}
        <div
          className={`relative ${showTabs ? "pb-[76px] lg:pb-0" : ""}`.trim()}
        >
          <RouteTransition />
          <Outlet />
        </div>

        {/* Bottom tab bar: mobile only. z-40 keeps it under the overlays, which
            sit at z-50 — quick entry covers it without needing to know it
            exists. */}
        {showTabs ? (
          <nav
            aria-label="Sections"
            className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 rule-t-ink bg-paper pb-2 lg:hidden"
          >
            {TABS.map((tab) => (
              <Link
                key={tab.to}
                to={tab.to}
                // min-w-0: a grid item's automatic minimum size is its content,
                // so without this "Green lots" widens its column and shoves
                // Roasters off the right edge of a 390px screen.
                className="min-w-0 cursor-pointer rule-r-soft px-0.5 pt-4.5 pb-5.5 text-center text-9 font-semibold tracking-label uppercase text-muted last:border-r-0"
                activeProps={{ className: "bg-ink text-paper" }}
              >
                {tab.label}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
    </QuickEntryIntentProvider>
  );
}
