import { Link, Outlet, createRootRoute } from "@tanstack/react-router";
import { ShellStats } from "../features/roasts/components/shell-stats";
import { AppErrorBoundary } from "../shared/errors/app-error-boundary";
import { QuickEntryIntentProvider } from "../shared/nav/quick-entry-intent-provider";
import { RouteNotFound } from "../shared/ui/route-states";

/**
 * The persistent shell. Four tabs, four top-level routes — the design's own
 * organising concept, so nothing else belongs up here.
 *
 * On mobile the tab strip scrolls horizontally rather than collapsing into a
 * menu: four items fit, and a hamburger would hide the app's entire structure
 * behind a tap.
 */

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
  return (
    <QuickEntryIntentProvider>
    <div className="min-h-screen bg-paper text-ink">
      <nav className="flex items-stretch overflow-x-auto rule-b-heavy bg-paper">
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

      <Outlet />
    </div>
    </QuickEntryIntentProvider>
  );
}
