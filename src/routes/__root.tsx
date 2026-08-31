import {
  Link,
  Outlet,
  createRootRoute,
  useRouterState,
} from "@tanstack/react-router";
import { Coffee, Flame, Home, Settings2 } from "lucide-react";
import { AppErrorBoundary } from "../shared/errors/app-error-boundary";
import { QuickEntryIntentProvider } from "../shared/nav/quick-entry-intent-provider";
import { RouteNotFound } from "../shared/ui/route-states";
import { RouteTransition } from "../shared/ui/route-transition";
import { QuickEntryButton } from "../shared/nav/quick-entry-button";

/**
 * The persistent shell. Four sections, four top-level routes — the design's own
 * organising concept, so nothing else belongs up here.
 *
 * Desktop uses the reference's persistent sidebar. Mobile gets its own top
 * application bar and bottom primary navigation rather than a shrunken or
 * hidden desktop control.
 */

/**
 * Routes that take over the screen on mobile, where the design hides the
 * application bars (`showChrome`). These are the forms — entry, edit,
 * cupping, lot — and the reason is that each one has its own pinned action bar;
 * a masthead above a form the user is already inside is one bar too many.
 *
 * The roast DETAIL route is deliberately absent: reading a roast is browsing,
 * not a task you have to finish.
 */
const isFullScreenForm = (pathname: string): boolean =>
  /\/(edit|cupping)\/?$/.test(pathname) ||
  /^\/green-lots\/[^/]+\/?$/.test(pathname);

/**
 * `match` is what lights the item up, and it is deliberately wider than `to`:
 * a machine, a lot or a run sheet is still inside the section you navigated
 * from, and a sidebar that goes dark when you open a detail page tells you you
 * have left the app.
 */
const SECTIONS = [
  { to: "/", label: "Home", Icon: Home, match: /^\/$/ },
  { to: "/green-lots", label: "Green lots", Icon: Coffee, match: /^\/green-lots/ },
  { to: "/roasts", label: "Roast log", Icon: Flame, match: /^\/roasts/ },
  { to: "/roasters", label: "Roasters", Icon: Settings2, match: /^\/roasters/ },
] as const;

export const Route = createRootRoute({
  component: RootShell,
  errorComponent: ({ error, reset }) => (
    <AppErrorBoundary error={error} reset={reset} />
  ),
  notFoundComponent: () => (
    <RouteNotFound
      title="No such page."
      detail="The four sections in the sidebar are the whole application."
    />
  ),
});

function RootShell() {
  return (
    <QuickEntryIntentProvider>
      <ApplicationShell />
    </QuickEntryIntentProvider>
  );
}

function ApplicationShell() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const showChrome = !isFullScreenForm(pathname);

  return (
    <div className={`min-h-screen bg-paper text-ink min-[761px]:flex ${showChrome ? "pb-14 min-[761px]:pb-0" : ""}`}>
        {showChrome ? (
          <header className="sticky top-0 z-30 flex h-[58px] items-center justify-between gap-3 rule-b-hair bg-paper-2 px-3.5 min-[761px]:hidden">
            <Brand />
            <QuickEntryButton label="Quick entry" ariaLabel="Mobile quick entry" />
          </header>
        ) : null}

        <aside
          aria-label="Sections"
          className="sticky top-0 hidden h-screen w-[190px] shrink-0 flex-col rule-r-hair bg-paper-2 px-4.5 pt-7 pb-5 min-[761px]:flex xl:w-[220px]"
        >
          <Brand />

          <nav className="mt-14 grid gap-1">
            {SECTIONS.map(({ to, label, Icon, match }) => {
              const active = match.test(pathname);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-[42px] cursor-pointer items-center gap-3 border-l-[3px] px-2.5 text-13 hover:bg-nav hover:text-ink ${
                    active ? "border-l-brown bg-nav font-bold text-ink" : "border-l-transparent text-muted"
                  }`}
                >
                  <Icon size={17} aria-hidden />
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto">
            <p className="rule-t-hair pt-4 font-mono text-10 tracking-label text-dim">
              ROAST LOG
            </p>
          </div>
        </aside>

        {/* `relative` is the transition panel's containing block: the curtain
            covers the routed page and nothing else, so the sidebar stays
            visible and clickable while a section loads. */}
        {/* Full width. The redesign caps its own canvas at 1250px, but a
            roast ledger is eleven columns and a wide screen is the only place
            they all fit — so the page takes the room it is given and the
            passages that must stay readable cap themselves instead. */}
        <main className="relative w-full min-w-0 flex-1 px-4 pt-5 pb-12 sm:px-6 min-[761px]:pb-18 lg:px-8 lg:pt-9 xl:px-12">
          <RouteTransition />
          <Outlet />
        </main>

        {showChrome ? (
          <nav
            aria-label="Primary navigation"
            className="fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-4 rule-t-hair bg-paper-2 min-[761px]:hidden"
          >
            {SECTIONS.map(({ to, label, Icon, match }) => {
              const active = match.test(pathname);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={`grid place-items-center content-center gap-1 text-9 ${
                    active ? "bg-nav font-bold text-ink" : "text-muted"
                  }`}
                >
                  <Icon size={16} aria-hidden />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        ) : null}
    </div>
  );
}

/** The mark and the wordmark. */
function Brand() {
  return (
    <div className="flex items-center gap-2.5 tracking-snug">
      <span className="grid h-[29px] w-[29px] place-items-center bg-ink font-sans text-11 leading-none font-bold tracking-mono text-paper">
        RL
      </span>
      <strong className="text-15 font-bold">Roast Log</strong>
    </div>
  );
}
