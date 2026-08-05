import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * §9: "Boundary lint rule fails on a deliberately bad import (actually test
 * this)."
 *
 * A boundary rule nobody has seen fail is a boundary rule that might not work.
 * Each case writes a genuinely illegal module, runs dependency-cruiser for
 * real, and asserts the specific rule that should have caught it — then deletes
 * the file. A rule that stops matching fails here rather than a year later,
 * when the graph has already tangled.
 */

const root = resolve(import.meta.dirname, "../..");
const scratch = resolve(root, "src/__boundary_probe__");

function cruise(): { ok: boolean; output: string } {
  try {
    const output = execFileSync(
      "npx",
      ["depcruise", "src", "--config", ".dependency-cruiser.cjs"],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return { ok: true, output };
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string };
    return { ok: false, output: `${failure.stdout ?? ""}${failure.stderr ?? ""}` };
  }
}

function withProbe(file: string, source: string) {
  mkdirSync(scratch, { recursive: true });
  writeFileSync(resolve(scratch, file), source, "utf8");
  return cruise();
}

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("architecture boundaries", () => {
  it("passes on the real source tree", () => {
    expect(cruise().ok).toBe(true);
  });

  it("rejects one feature importing another", () => {
    mkdirSync(resolve(root, "src/features/roasts/__probe__"), {
      recursive: true,
    });
    const bad = resolve(
      root,
      "src/features/roasts/__probe__/cross-feature.ts",
    );
    writeFileSync(
      bad,
      `import { cupTotal } from "../../cupping/lib/sca-score";\nexport const probe = cupTotal;\n`,
      "utf8",
    );

    try {
      const result = cruise();
      expect(result.ok).toBe(false);
      expect(result.output).toContain("no-cross-feature");
    } finally {
      rmSync(resolve(root, "src/features/roasts/__probe__"), {
        recursive: true,
        force: true,
      });
    }
  });

  it("rejects shared/ importing a feature", () => {
    mkdirSync(resolve(root, "src/shared/__probe__"), { recursive: true });
    const bad = resolve(root, "src/shared/__probe__/upward.ts");
    writeFileSync(
      bad,
      `import { cupTotal } from "../../features/cupping/lib/sca-score";\nexport const probe = cupTotal;\n`,
      "utf8",
    );

    try {
      const result = cruise();
      expect(result.ok).toBe(false);
      expect(result.output).toContain("shared-imports-nothing-above");
    } finally {
      rmSync(resolve(root, "src/shared/__probe__"), {
        recursive: true,
        force: true,
      });
    }
  });

  it("rejects a component reaching into generated gql internals", () => {
    const result = withProbe(
      "gql-leak.ts",
      `import type { RoastStatus } from "../gql/graphql";\nexport type Probe = RoastStatus;\n`,
    );

    expect(result.ok).toBe(false);
    expect(result.output).toContain("gql-only-from-feature-graphql");
  });

  it("rejects entities/ importing a feature", () => {
    mkdirSync(resolve(root, "src/entities/__probe__"), { recursive: true });
    const bad = resolve(root, "src/entities/__probe__/upward.ts");
    writeFileSync(
      bad,
      `import { cupTotal } from "../../features/cupping/lib/sca-score";\nexport const probe = cupTotal;\n`,
      "utf8",
    );

    try {
      const result = cruise();
      expect(result.ok).toBe(false);
      expect(result.output).toContain("entities-not-upward");
    } finally {
      rmSync(resolve(root, "src/entities/__probe__"), {
        recursive: true,
        force: true,
      });
    }
  });
});
