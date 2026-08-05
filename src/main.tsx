import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ApolloProvider } from "@apollo/client/react";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { apolloClient } from "./shared/apollo/client";
import { useMockApi } from "./shared/config/env";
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
  // Isolated local development only. MSW is not an API and it is not security
  // for anything deployed (§3, §11) — a production build must talk to a real
  // backend with real authorization.
  if (import.meta.env.DEV && useMockApi) {
    const { startMockApi } = await import("./test/browser");
    await startMockApi();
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
