import { describe, expect, it } from "vitest";
import {
  listCount,
  listIncludes,
  parseList,
  serialiseList,
  toggleInList,
} from "./filter-tokens";

/**
 * The round trip §4 asks for by name: empty, one value, several, duplicates,
 * encoded characters, malformed.
 *
 * This is the contract the whole filter system rests on. If read and write ever
 * disagree, a filtered URL stops meaning what the table shows — and that
 * failure is invisible until someone shares a link.
 */
describe("filter token round trip", () => {
  it("empty", () => {
    expect(parseList(undefined)).toBeUndefined();
    expect(parseList("")).toBeUndefined();
    expect(serialiseList([])).toBeUndefined();
  });

  it("one value", () => {
    expect(parseList("washed")).toEqual(["washed"]);
    expect(serialiseList(["washed"])).toBe("washed");
  });

  it("several values, canonicalised by sorting on write", () => {
    expect(serialiseList(["washed", "natural"])).toBe("natural,washed");
    expect(serialiseList(["natural", "washed"])).toBe("natural,washed");
    expect(parseList("natural,washed")).toEqual(["natural", "washed"]);
  });

  it("duplicates collapse on both sides", () => {
    expect(parseList("a,b,a")).toEqual(["a", "b"]);
    expect(serialiseList(["a", "b", "a"])).toBe("a,b");
  });

  it("empty segments are dropped, not turned into empty strings", () => {
    expect(parseList(",,a,,b,")).toEqual(["a", "b"]);
    expect(serialiseList(["a", "", "b"])).toBe("a,b");
  });

  it("survives percent-encoded characters", () => {
    // Slugs are the contract, but the URL layer decodes before we ever see the
    // value — so a decoded space must not silently split into two tokens.
    const decoded = decodeURIComponent("guji%20uraga,kenya%20aa");
    expect(parseList(decoded)).toEqual(["guji uraga", "kenya aa"]);
    expect(serialiseList(["guji uraga", "kenya aa"])).toBe(
      "guji uraga,kenya aa",
    );
  });

  it("degrades on malformed input instead of throwing", () => {
    expect(() => parseList(",,,")).not.toThrow();
    expect(parseList(",,,")).toBeUndefined();
    expect(parseList("[]")).toEqual(["[]"]);
    // A JSON array left over from an older build reads as one junk token, and
    // the filter simply matches nothing. It does not blow up the route.
    expect(parseList('["a"')).toEqual(['["a"']);
  });

  it("is idempotent through any number of trips", () => {
    const start = "b,a,c,a";
    const once = serialiseList(parseList(start) ?? []);
    const twice = serialiseList(parseList(once ?? "") ?? []);
    expect(once).toBe("a,b,c");
    expect(twice).toBe(once);
  });
});

describe("toggling", () => {
  it("adds a missing value and keeps the list canonical", () => {
    expect(toggleInList("b", "a")).toBe("a,b");
  });

  it("removes a present value", () => {
    expect(toggleInList("a,b", "a")).toBe("b");
  });

  it("removing the last value clears the param entirely", () => {
    // undefined, not "" — an empty param would leave `?bean=` in the URL and
    // register as an active filter forever.
    expect(toggleInList("a", "a")).toBeUndefined();
  });

  it("reports membership and count", () => {
    expect(listIncludes("a,b", "b")).toBe(true);
    expect(listIncludes(undefined, "b")).toBe(false);
    expect(listCount("a,b,a")).toBe(2);
    expect(listCount(undefined)).toBe(0);
  });
});
