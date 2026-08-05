import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";

/**
 * Browser-side mock API for isolated local development — `pnpm dev` with no
 * backend running. Started from main.tsx only when VITE_USE_MOCK_API is on,
 * and never in a production build.
 */
export const worker = setupWorker(...handlers);

export async function startMockApi(): Promise<void> {
  await worker.start({
    onUnhandledRequest: "bypass",
    quiet: true,
    serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
  });
}
