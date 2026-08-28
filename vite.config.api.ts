import { defineConfig } from "vite";

/**
 * The API as a standalone Node bundle.
 *
 * Node cannot run this source directly: its type stripping is happy with the
 * syntax but its ESM resolver requires file extensions, and every import in
 * `api/` and `src/` is extensionless. Rather than rewrite hundreds of import
 * specifiers to satisfy one runtime, the API is bundled by the tool that
 * already understands them.
 *
 * `pnpm dev` uses this bundle before spawning the same standalone API process;
 * `pnpm api` builds and runs it without the client.
 */
export default defineConfig({
  build: {
    ssr: "api/main.ts",
    outDir: "dist/api",
    emptyOutDir: true,
    target: "node24",
    rollupOptions: { output: { entryFileNames: "main.js" } },
  },
});
