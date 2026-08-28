import { setupWorker } from "msw/browser";
import { graphqlHandler, handlers } from "./handlers";
import type { MockApiMode } from "../shared/config/env";

/**
 * Browser-side mock API, for development only.
 *
 * IT IS NOT THE RUNTIME'S AUTHORITY. In the default mode it registers the
 * GraphQL handler alone, so `/api` is never intercepted and every roast, event,
 * plan, outcome and artifact goes to the real local service and its SQLite
 * file. What stays mocked is the surface nothing durable exists for yet —
 * roasters and the Todo board's current-work/attention views — and that is a
 * documented gap, not a fallback. Deferred work itself is REST and durable.
 *
 * `VITE_USE_MOCK_API=true` registers everything, which is the old behaviour and
 * is for working on the UI with no backend running. Nothing is durable there,
 * and the console says so.
 */
export const startMockApi = async (mode: MockApiMode): Promise<void> => {
  const worker = setupWorker(...(mode === "ALL" ? handlers : [graphqlHandler]));
  await worker.start({
    onUnhandledRequest: "bypass",
    quiet: true,
    serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
  });
};
