import {
  Link,
  Outlet,
  createRootRoute,
  useRouterState,
} from "@tanstack/react-router";
import { CurrentRoasterProvider, useCurrentRoaster } from "../shared/roaster/current-roaster";
import { AccountIcon, BeanIcon, CupIcon, LogIcon, RoasterIcon, SearchIcon } from "../shared/ui/poster/icons";
import { AppErrorBoundary } from "../shared/errors/app-error-boundary";
import { QuickEntryIntentProvider } from "../shared/nav/quick-entry-intent-provider";
import { RouteNotFound } from "../shared/ui/route-states";

/**
 * The poster shell: wordmark, roaster switcher and two icon buttons across the
 * top; four sections and "Add green lot" down the left. `match` is wider than
 * `to` so a detail page keeps its section lit.
 */
const SECTIONS = [
  { to: "/roasts", label: "Roast log", Icon: LogIcon, match: /^\/($|roasts(?!\/[^/]+\/cupping)|plans\/[^/]+\/record)/ },
  { to: "/green-lots", label: "Green lots", Icon: BeanIcon, match: /^\/(green-lots|plans(?!\/[^/]+\/record))/ },
  { to: "/roasts", label: "Cupping", Icon: CupIcon, match: /^\/roasts\/[^/]+\/cupping/ },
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
      <QuickEntryIntentProvider>
        <ApplicationShell />
      </QuickEntryIntentProvider>
    </CurrentRoasterProvider>
  );
}

function ApplicationShell() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <div
      className="poster"
      style={{ boxSizing: "border-box", maxWidth: 1440, margin: "0 auto", padding: "24px 32px 56px", display: "flex", flexDirection: "column", gap: 28 }}
    >
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "16px 40px" }}>
        <Link to="/" style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-.03em" }}>
          ROAST LOG
        </Link>
        <RoasterSwitcher />
        <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
          <Link to="/roasts" aria-label="Search" style={iconButton}>
            <SearchIcon />
          </Link>
          <a href="/cdn-cgi/access/logout" aria-label="Account" style={iconButton}>
            <AccountIcon />
          </a>
        </div>
      </header>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 32, alignItems: "flex-start" }}>
        <nav aria-label="Main" style={{ flex: "1 1 200px", maxWidth: 232, display: "flex", flexDirection: "column", gap: 4 }}>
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
          <Link
            to="/green-lots/new"
            style={{ marginTop: 20, height: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 3, border: "1px solid var(--ink-text)", fontSize: 14, fontWeight: 500 }}
          >
            Add green lot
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

/** One link per roaster; the selected one is underlined. */
function RoasterSwitcher() {
  const { roasters, current, select } = useCurrentRoaster();
  if (roasters.state !== "ready") return null;
  return (
    <div style={{ display: "flex", gap: 20, fontSize: 12, fontWeight: 500, letterSpacing: ".04em" }}>
      {roasters.data.map((roaster) => {
        const on = roaster.id === current?.id;
        return (
          <button
            key={roaster.id}
            type="button"
            onClick={() => select(roaster.id)}
            aria-pressed={on}
            style={{
              border: 0,
              background: "transparent",
              padding: "0 0 2px",
              cursor: "pointer",
              font: "inherit",
              letterSpacing: "inherit",
              color: on ? "var(--ink-text)" : "var(--muted)",
              borderBottom: on ? "1.5px solid var(--ink-text)" : "1.5px solid transparent",
            }}
          >
            {roaster.name.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
