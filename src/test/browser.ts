import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";
import type { MockApiMode } from "../shared/config/env";

/** Browser-side REST mock API for explicit, non-durable frontend work. */
export const startMockApi = async (mode: MockApiMode): Promise<void> => {
  if (mode !== "ALL") return;
  const worker = setupWorker(...handlers);
  await worker.start({
    onUnhandledRequest: "bypass",
    quiet: true,
    serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
  });
};
