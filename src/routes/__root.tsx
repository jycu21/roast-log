import {
  Link,
  Outlet,
  createRootRoute,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { CurrentRoasterProvider } from "../shared/roaster/current-roaster";
import { useEffect, type ReactNode } from "react";
import { AccountIcon, BeanIcon, CupIcon, LogIcon, RoasterIcon, SearchIcon } from "../shared/ui/poster/icons";
import { AppErrorBoundary } from "../shared/errors/app-error-boundary";
import { RouteNotFound } from "../shared/ui/route-states";
import { CanEditProvider, useSessionCanEdit } from "../shared/session/can-edit";
import { PageBand, helperStyle } from "../shared/ui/poster/page";

/**
 * The poster shell: wordmark, the four sections, "Plan a roast" and the icon
 * buttons in one bar across the top, so every page gets the full width. Under
 * 1180px the sections use their short names, from 768 to 1023px they take a
 * row of their own, and under 768px they become a tab bar pinned to the bottom
 * with Record roast in the middle (see index.css). `match` is wider than `to`
 * so a detail page keeps its section lit.
 */
const SECTIONS = [
  { to: "/", label: "Roast log", short: "Log", Icon: LogIcon, match: /^\/($|roasts|pending|record|plans\/[^/]+\/record)/ },
  { to: "/lots", label: "Green lots", short: "Lots", Icon: BeanIcon, match: /^\/(lots|green-lots|plans(?!\/[^/]+\/record))/ },
  { to: "/cupping", label: "Cupping", short: "Cupping", Icon: CupIcon, match: /^\/cupping/ },
  { to: "/roasters", label: "Roasters", short: "Roasters", Icon: RoasterIcon, match: /^\/roasters/ },
] as const;

/** Pages that are a form: on a phone they drop the tab bar and pin their own buttons to the bottom. */
const FORM_PAGE = /^\/(record|plans\/|roasts\/[^/]+\/record|cupping\/new|green-lots\/new|green-lots\/[^/]+\/edit)/;

/**
 * View only: every page that shows something opens, with its saving parts
 * hidden by the page. A blank form for something new has nothing to show, so a
 * visitor gets a sign-in note; editing something that exists becomes its page.
 */
const NEW_ONLY = /^\/(record|plans\/new|cupping\/new|green-lots\/new)\/?$/;
const EDITOR = /^\/(roasts|green-lots|plans)\/([^/]+)\/(record|edit)\/?$/;

export const Route = createRootRoute({
  component: RootShell,
  errorComponent: ({ error, reset }) => (
    <AppErrorBoundary error={error} reset={reset} />
  ),
  notFoundComponent: () => (
    <RouteNotFound
      title="No such page."
      detail="The four sections across the top are the whole application."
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
  const active = (match: RegExp) => match.test(pathname);
  const canEdit = useSessionCanEdit();
  const viewOnly = canEdit === false;

  return (
    <div
      className={`poster shell${FORM_PAGE.test(pathname) && !viewOnly ? " form-page" : ""}${viewOnly ? " view-only-mode" : ""}`}
      style={{ boxSizing: "border-box", maxWidth: 1440, margin: "0 auto", display: "flex", flexDirection: "column", gap: 28 }}
    >
      <header className="shell-header">
        <Link to="/" style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-.03em" }}>
          ROAST LOG
        </Link>
        <nav aria-label="Main" className="shell-nav">
          {SECTIONS.map(({ to, label, short, Icon, match }) => (
            <Link
              key={label}
              to={to}
              className="nav"
              aria-current={active(match) ? "page" : undefined}
              style={active(match) ? { background: "var(--green-light)", color: "var(--ink)" } : undefined}
            >
              <Icon />
              <span className="nav-long">{label}</span>
              <span className="nav-short" aria-hidden="true">{short}</span>
            </Link>
          ))}
          {viewOnly ? null : (
            <Link to="/plans/new" search={{}} className="nav-add">
              Plan a roast
            </Link>
          )}
        </nav>
        <div className="shell-icons">
          <Link to="/" hash="search" aria-label="Search" style={iconButton}>
            <SearchIcon />
          </Link>
          {viewOnly && (
            <a href="/api/login" className="view-only" title="Anyone can look. Sign in to make changes.">
              View only · Sign in
            </a>
          )}
          {canEdit === true && (
            <a href="/cdn-cgi/access/logout" aria-label="Sign out" title="Sign out" style={iconButton}>
              <AccountIcon />
            </a>
          )}
        </div>
      </header>
      <main
        className="route-transition-surface"
        style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 28 }}
      >
        <CanEditProvider value={!viewOnly}>
          {viewOnly && NEW_ONLY.test(pathname) ? <ViewOnlyNote /> : viewOnly && EDITOR.test(pathname) ? <ToViewPage pathname={pathname} /> : <Outlet />}
        </CanEditProvider>
      </main>
      <nav aria-label="Sections" className="tab-bar">
        {SECTIONS.slice(0, 2).map((section) => <Tab key={section.label} {...section} on={active(section.match)} />)}
        {viewOnly ? null : <Link to="/record" search={{}} aria-label="Record roast" className="tab-record">+</Link>}
        {SECTIONS.slice(2).map((section) => <Tab key={section.label} {...section} on={active(section.match)} />)}
      </nav>
    </div>
  );
}

/** A visitor who follows a link into an editor lands on the page it edits. */
function ToViewPage({ pathname }: { pathname: string }) {
  const router = useRouter();
  useEffect(() => {
    router.history.replace(pathname.replace(EDITOR, "/$1/$2"));
  }, [router, pathname]);
  return null;
}

function ViewOnlyNote() {
  return (
    <>
      <PageBand title="View only" />
      <p style={helperStyle}>
        This page is for recording and editing. <a href="/api/login" style={{ textDecoration: "underline" }}>Sign in</a> to use it,
        or <Link to="/" style={{ textDecoration: "underline" }}>go back to the roast log</Link>.
      </p>
    </>
  );
}

function Tab({ to, short, Icon, on }: { to: string; short: string; Icon: () => ReactNode; on: boolean }) {
  return (
    <Link to={to} className="tab" aria-current={on ? "page" : undefined}>
      <span className="tab-icon"><Icon /></span>
      {short}
    </Link>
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

