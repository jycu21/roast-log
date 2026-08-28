import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ApolloProvider } from "@apollo/client/react";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { apolloClient } from "./shared/apollo/client";
import { mockApiMode } from "./shared/config/env";
import { AppErrorBoundary } from "./shared/errors/app-error-boundary";
import { RoutePending, RouteNotFound } from "./shared/ui/route-states";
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
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

async function start() {
  /**
   * Development only, and never for `/api`.
   *
   * The roast log's own data — roasts, events, plans, outcomes, artifacts — is
   * served over REST by the real local service backed by SQLite and a real
   * artifact directory. MSW covers the screens still on GraphQL, which have no
   * durable implementation yet and are mocked rather than broken.
   *
   * A production build starts no mock at all.
   */
  if (import.meta.env.DEV) {
    const { startMockApi } = await import("./test/browser");
    await startMockApi(mockApiMode);
    console.info(
      mockApiMode === "ALL"
        ? "[roast-log] MOCK MODE — nothing you enter is saved anywhere."
        : "[roast-log] REST is the real local API (SQLite). Roasters and the Todo board's current-work/attention views are still mocked and are not durable.",
    );
  }

  const container = document.getElementById("root");
  if (!container) throw new Error("#root is missing from index.html");

  createRoot(container).render(
    <StrictMode>
      <ApolloProvider client={apolloClient}>
        <RouterProvider router={router} />
      </ApolloProvider>
    </StrictMode>,
  );
}

void start();
