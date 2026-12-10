import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { mockApiMode } from "./shared/config/env";
import { AppErrorBoundary } from "./shared/errors/app-error-boundary";
import { RoutePending, RouteNotFound } from "./shared/ui/route-states";
import { routeViewTransition } from "./shared/ui/route-transition";
import { routeTree } from "./routeTree.gen";
import "./index.css";

const router = createRouter({
  routeTree,
  defaultPendingComponent: RoutePending,
  defaultErrorComponent: ({ error, reset }) => (
    <AppErrorBoundary error={error} reset={reset} />
  ),
  defaultNotFoundComponent: () => <RouteNotFound />,
  scrollRestoration: true,
  defaultViewTransition: routeViewTransition,
  // Wait for a page's loader on every visit, not only the first, so the view
  // transition snapshot holds the page's content rather than its old data.
  defaultStaleReloadMode: "blocking",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

async function start() {
  /**
   * Development only, and only when explicitly requested.
   *
   * The roast log's own data — roasts, events, plans, outcomes, artifacts — is
   * served over REST by the real local service backed by SQLite and a real
   * artifact directory. The default registers no mocks at all.
   *
   * A production build starts no mock at all.
   */
  if (import.meta.env.DEV && mockApiMode === "ALL") {
    const { startMockApi } = await import("./test/browser");
    await startMockApi(mockApiMode);
    console.info("[roast-log] MOCK MODE — nothing you enter is saved anywhere.");
  }

  const container = document.getElementById("root");
  if (!container) throw new Error("#root is missing from index.html");

  createRoot(container).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

void start();
