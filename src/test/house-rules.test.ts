import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const THIS_FILE = "src/test/house-rules.test.ts";

// Untracked files count too: a rule that only sees committed files misses the
// file being written right now.
const sourceFiles = execSync(
  "git ls-files --cached --others --exclude-standard -- 'src/**/*.ts' 'src/**/*.tsx' 'src/**/*.css' 'api/**/*.ts' 'worker/**/*.ts'",
  { cwd: process.cwd(), encoding: "utf8" },
)
  .split("\n")
  .filter((file) => file && existsSync(file) && file !== THIS_FILE);

const filesMatching = (pattern: RegExp) =>
  sourceFiles.filter((file) => pattern.test(readFileSync(file, "utf8")));

describe("house rules", () => {
  it("never uses the word anchor; say baseline or FC+", () => {
    // SVG's text-anchor attribute is the platform's name, not ours.
    expect(filesMatching(/(?<!text-?)anchor/i)).toEqual([]);
  });

  it("names the neon change colour only in the stylesheet", () => {
    expect(filesMatching(/#(E4F04A|EDF38C)\b/i).filter((file) => file !== "src/index.css")).toEqual([]);
  });
});
