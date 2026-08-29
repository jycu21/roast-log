import { defineConfig } from "vitest/config"; // not 'vite' — gives you the test block
import react from "@vitejs/plugin-react";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import tailwindcss from "@tailwindcss/vite";

/**
 * The API is a SEPARATE PROCESS, and this only forwards to it.
 *
 * `pnpm dev` starts both (see scripts/dev.mjs), so the roaster still runs one
 * command — but the local service is the same standalone process that runs in
 * operation, rather than a copy of the application graph living inside a build
 * config. Two things fall out of that and both matter: the config stays free of
 * application source, and what development talks to is exactly what operation
 * talks to.
 *
 * There is no fallback. If the API is not up, `/api` fails here — loudly, as a
 * failed request — rather than being quietly answered by a mock.
 */
const API_PORT = Number(process.env.ROAST_LOG_PORT ?? 8787);

export default defineConfig({
  plugins: [
    // router plugin MUST come before react()
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  build: { outDir: "dist/client" },
  server: {
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${API_PORT}`,
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    exclude: ["worker/test/**", "node_modules/**", "dist/**"],
    restoreMocks: true,
    clearMocks: true,
  },
});
