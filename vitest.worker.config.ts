import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        main: "./worker/index.ts",
        miniflare: { d1Databases: ["DB"], r2Buckets: ["ARTIFACTS"], bindings: { ACCESS_GUARD: "off" } },
      }),
    ],
    test: {
      include: ["worker/test/**/*.test.ts"],
      setupFiles: ["./worker/test/setup.ts"],
      provide: { migrations },
      testTimeout: 30_000,
    },
  };
});

declare module "vitest" {
  export interface ProvidedContext {
    migrations: Awaited<ReturnType<typeof readD1Migrations>>;
  }
}
