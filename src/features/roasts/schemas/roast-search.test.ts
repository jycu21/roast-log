import { describe, expect, it } from "vitest";
import { roastSearchSchema } from "./roast-search";
import { toRoastFilter, toRoastSort, activeFilterCount } from "../lib/roast-filter";

/**
 * §9: "Malformed URL filters degrade instead of throwing (test this)."
 *
 * Every field is `.catch(undefined)`, so a stale or hand-mangled link opens the
 * log with that one filter off rather than showing an error page.
 */
describe("roast search schema", () => {
  it("parses a well-formed URL", () => {
    const parsed = roastSearchSchema.parse({
      q: "kenya",
      bean: "kenya-kiambu-aa,ethiopia-guji-uraga",
      status: "ready,cupped",
      from: "2026-07-01",
      to: "2026-08-01",
      sort: "score",
      dir: "desc",
    });

    expect(parsed.bean).toBe("kenya-kiambu-aa,ethiopia-guji-uraga");
    expect(parsed.sort).toBe("score");
    expect(parsed.dir).toBe("desc");
  });

  it("drops an unknown sort field instead of throwing", () => {
    const parsed = roastSearchSchema.parse({ sort: "vibes", dir: "sideways" });
    expect(parsed.sort).toBeUndefined();
    expect(parsed.dir).toBeUndefined();
  });

  it("drops a malformed date instead of throwing", () => {
    expect(() =>
      roastSearchSchema.parse({ from: "last tuesday", to: "2026-13-45" }),
    ).not.toThrow();

    const parsed = roastSearchSchema.parse({
      from: "last tuesday",
      to: "2026-13-45",
    });
    expect(parsed.from).toBeUndefined();
    expect(parsed.to).toBeUndefined();
  });

  it("survives a JSON-encoded array left over from an older build", () => {
    const parsed = roastSearchSchema.parse({ bean: '["a","b"]' });
    expect(parsed.bean).toBe('["a","b"]');

    // The comma inside the JSON splits it into two junk tokens. Neither
    // matches a lot slug, so the table comes back empty — which is the
    // degradation §9 asks for. The route does not fail.
    expect(toRoastFilter(parsed)?.lotSlugs).toEqual(['["a"', '"b"]']);
  });

  it("ignores params it has never heard of", () => {
    const parsed = roastSearchSchema.parse({ utm_source: "slack", q: "kenya" });
    expect(parsed.q).toBe("kenya");
    expect("utm_source" in parsed).toBe(false);
  });
});

describe("search params to GraphQL variables", () => {
  it("sends no filter at all when nothing is selected", () => {
    expect(toRoastFilter(roastSearchSchema.parse({}))).toBeUndefined();
  });

  it("splits comma lists and maps status slugs to enum values", () => {
    const filter = toRoastFilter(
      roastSearchSchema.parse({ status: "ready,cupped", bean: "a,b" }),
    );
    expect(filter?.status).toEqual(["READY", "CUPPED"]);
    expect(filter?.lotSlugs).toEqual(["a", "b"]);
  });

  it("drops status slugs that are not real statuses", () => {
    const filter = toRoastFilter(
      roastSearchSchema.parse({ status: "ready,banana" }),
    );
    expect(filter?.status).toEqual(["READY"]);
  });

  it("sends no sort when the params are absent, so the server default applies", () => {
    expect(toRoastSort(roastSearchSchema.parse({}))).toBeUndefined();
    expect(toRoastSort(roastSearchSchema.parse({ sort: "dtr" }))).toEqual({
      field: "DTR",
      direction: "ASC",
    });
    expect(
      toRoastSort(roastSearchSchema.parse({ sort: "dtr", dir: "desc" })),
    ).toEqual({ field: "DTR", direction: "DESC" });
  });

  it("counts every active filter, including each value in a list", () => {
    expect(
      activeFilterCount(
        roastSearchSchema.parse({ bean: "a,b", status: "ready", q: "kenya" }),
      ),
    ).toBe(4);
    expect(activeFilterCount(roastSearchSchema.parse({}))).toBe(0);
  });
});
