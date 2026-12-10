import {
  Link,
  Outlet,
  createRootRoute,
  useRouterState,
} from "@tanstack/react-router";
import { CurrentRoasterProvider } from "../shared/roaster/current-roaster";
import { AccountIcon, BeanIcon, CupIcon, LogIcon, PlusIcon, RoasterIcon, SearchIcon } from "../shared/ui/poster/icons";
import { AppErrorBoundary } from "../shared/errors/app-error-boundary";
import { RouteNotFound } from "../shared/ui/route-states";

/**
 * The poster shell: wordmark and icon buttons across the top; four sections and
 * "Plan a roast" down the left. On a phone the sections become a bar pinned to
 * the bottom and "Plan a roast" moves to a header button (see `.shell-nav` in
 * index.css). `match` is wider than `to` so a detail page keeps its section lit.
 */
const SECTIONS = [
  { to: "/", label: "Roast log", Icon: LogIcon, match: /^\/($|roasts(?!\/[^/]+\/cupping)|plans\/[^/]+\/record)/ },
  { to: "/green-lots", label: "Green lots", Icon: BeanIcon, match: /^\/(green-lots|plans(?!\/[^/]+\/record))/ },
  { to: "/cupping", label: "Cupping", Icon: CupIcon, match: /^\/(cupping|roasts\/[^/]+\/cupping)/ },
  { to: "/roasters", label: "Roasters", Icon: RoasterIcon, match: /^\/roasters/ },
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
    <CurrentRoasterProvider>
      <ApplicationShell />
    </CurrentRoasterProvider>
  );
}

function ApplicationShell() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <div
      className="poster shell"
      style={{ boxSizing: "border-box", maxWidth: 1440, margin: "0 auto", display: "flex", flexDirection: "column", gap: 28 }}
    >
      <header className="shell-header">
        <Link to="/" style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-.03em" }}>
          ROAST LOG
        </Link>
        <div className="shell-icons">
          <Link to="/plans/new" search={{}} aria-label="Plan a roast" className="phone-only" style={iconButton}>
            <PlusIcon size={22} />
          </Link>
          <Link to="/" hash="search" aria-label="Search" style={iconButton}>
            <SearchIcon />
          </Link>
          <a href="/cdn-cgi/access/logout" aria-label="Account" style={iconButton}>
            <AccountIcon />
          </a>
        </div>
      </header>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 32, alignItems: "flex-start" }}>
        <nav aria-label="Main" className="shell-nav">
          {SECTIONS.map(({ to, label, Icon, match }) => {
            const active = match.test(pathname);
            return (
              <Link
                key={label}
                to={to}
                className="nav"
                aria-current={active ? "page" : undefined}
                style={active ? { background: "var(--green-light)", color: "var(--ink)" } : undefined}
              >
                <Icon />
                {label}
              </Link>
            );
          })}
          <Link to="/plans/new" search={{}} className="nav-add">
            Plan a roast
          </Link>
        </nav>
        <main
          className="route-transition-surface"
          style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 28 }}
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}

const iconButton = {
  width: 44,
  height: 44,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: 0,
  background: "transparent",
  cursor: "pointer",
} as const;

