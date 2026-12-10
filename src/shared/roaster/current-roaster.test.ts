import { describe, expect, it } from "vitest";
import type { Roaster } from "../api/contracts";
import { mostRecentlyUsed } from "./current-roaster";

const roaster = (id: string, lastUsedAt: string | null): Roaster => ({ id, name: id, lastUsedAt, controls: [], sizes: [] });

describe("the roaster the app opens on", () => {
  it("is the one used last, else the first", () => {
    expect(mostRecentlyUsed([roaster("m2", null), roaster("m10", "2026-08-30T11:04:51Z")])?.id).toBe("m10");
    expect(mostRecentlyUsed([roaster("m2", null), roaster("m10", null)])?.id).toBe("m2");
    expect(mostRecentlyUsed([])).toBeNull();
  });
});
