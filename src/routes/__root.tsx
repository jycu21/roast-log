import { useState } from "react";
import {
  Link,
  Outlet,
  createRootRoute,
  useRouterState,
} from "@tanstack/react-router";
import { Coffee, Flame, LayoutDashboard, Menu, Settings2 } from "lucide-react";
import { AppErrorBoundary } from "../shared/errors/app-error-boundary";
import { QuickEntryIntentProvider } from "../shared/nav/quick-entry-intent-provider";
import { RouteNotFound } from "../shared/ui/route-states";
import { RouteTransition } from "../shared/ui/route-transition";

/**
 * The persistent shell. Four sections, four top-level routes — the design's own
 * organising concept, so nothing else belongs up here.
 *
 * The redesign moves navigation from a top strip to a left sidebar, which is
 * what lets the sections keep their names at every width instead of fighting a
 * 390px row for them. Below `lg` the sidebar becomes a drawer behind a
 * hamburger, because 236px of a phone is most of the phone.
 */

/**
 * Routes that take over the screen on mobile, where the design hides the
 * drawer's trigger row (`showChrome`). These are the forms — entry, edit,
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
  { to: "/", label: "Home", Icon: LayoutDashboard, match: /^\/$/ },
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
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const [drawer, setDrawer] = useState(false);
  const showChrome = !isFullScreenForm(pathname);

  return (
    <QuickEntryIntentProvider>
      <div className="min-h-screen bg-paper text-ink lg:flex">
        {showChrome ? (
          <header className="flex h-[58px] items-center gap-3 rule-b-hair px-4 lg:hidden">
            <button
              type="button"
              onClick={() => setDrawer((open) => !open)}
              aria-label="Open navigation"
              aria-expanded={drawer}
              className="cursor-pointer bg-transparent p-1.5"
            >
              <Menu size={20} aria-hidden />
            </button>
            {/* Once, beside the mark. The sidebar's own brand is off-screen at
                this width, so this is the only wordmark on the page. */}
            <Brand />
          </header>
        ) : null}

        {/* The scrim is the drawer's dismiss target. It exists only while the
            drawer is open, so it can never swallow a tap on the page. */}
        {drawer ? (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setDrawer(false)}
            className="fixed inset-0 z-20 cursor-default bg-ink/40 lg:hidden"
          />
        ) : null}

        <aside
          aria-label="Sections"
          className={`fixed inset-y-0 z-30 flex w-[236px] shrink-0 flex-col rule-r-hair bg-surface px-4.5 pt-7 pb-5 transition-[left] duration-200 lg:static lg:left-0 lg:min-h-screen ${
            drawer ? "left-0 shadow-drawer" : "-left-[240px]"
          }`}
        >
          <Brand />

          <nav className="mt-14 grid gap-1">
            {SECTIONS.map(({ to, label, Icon, match }) => {
              const active = match.test(pathname);
              return (
                <Link
                  key={to}
                  to={to}
                  onClick={() => setDrawer(false)}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex cursor-pointer items-center gap-3 px-2.5 py-2.75 text-13 hover:bg-nav hover:text-ink ${
                    active ? "bg-nav font-bold text-ink" : "text-muted"
                  }`}
                >
                  <Icon size={17} aria-hidden />
                  {label}
                  {/* A 5px square, not a chevron. It marks the row you are on
                      without implying the row goes anywhere further. */}
                  {active ? (
                    <span className="absolute right-2.75 block h-[5px] w-[5px] bg-brown" />
                  ) : null}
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
        <main className="relative w-full min-w-0 flex-1 px-5 pt-7 pb-16 sm:px-8 lg:px-14 lg:pt-10">
          <RouteTransition />
          <Outlet />
        </main>
      </div>
    </QuickEntryIntentProvider>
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
