import { describe, expect, it } from "vitest";
import { buildSchema, graphql as executeGraphQL, validate, parse } from "graphql";
import schemaSource from "../../schema.graphql?raw";
import { roastResolvers } from "./handlers/roasts";
import { greenLotResolvers } from "./handlers/green-lots";
import { roasterResolvers } from "./handlers/roasters";
import { logRoast, queryRoasts, resetDb } from "./db";

/**
 * The mock API is the substrate every component test runs on. If it drifts from
 * schema.graphql, every one of those tests starts lying — so it gets its own
 * coverage rather than being taken on trust.
 */

const schema = buildSchema(schemaSource);
const rootValue = {
  ...roastResolvers,
  ...greenLotResolvers,
  ...roasterResolvers,
};

const run = (source: string, variableValues?: Record<string, unknown>) =>
  executeGraphQL({ schema, source, rootValue, variableValues });

describe("mock API", () => {
  it("resolves every root field the schema declares", () => {
    const queryType = schema.getQueryType();
    const mutationType = schema.getMutationType();
    const declared = [
      ...Object.keys(queryType?.getFields() ?? {}),
      ...Object.keys(mutationType?.getFields() ?? {}),
    ];

    const missing = declared.filter((field) => !(field in rootValue));
    expect(missing).toEqual([]);
  });

  it("serves the seeded roast log", async () => {
    const result = await run(`
      query {
        roasts(first: 50) {
          totalCount
          unfilteredCount
          edges { node { batch status greenLot { name } } }
        }
      }
    `);

    expect(result.errors).toBeUndefined();
    const roasts = (
      result.data as { roasts: { totalCount: number; edges: unknown[] } }
    ).roasts;
    expect(roasts.totalCount).toBe(14);
    expect(roasts.edges).toHaveLength(14);
  });

  it("derives DTR and weight loss rather than storing them", async () => {
    const result = await run(`
      query {
        roasts(first: 1, sort: { field: ROAST_DATE, direction: ASC }) {
          edges { node { batch dtrPct weightLossPct developmentSeconds totalSeconds } }
        }
      }
    `);

    const node = (
      result.data as {
        roasts: {
          edges: {
            node: {
              batch: string;
              dtrPct: number;
              weightLossPct: number;
              developmentSeconds: number;
              totalSeconds: number;
            };
          }[];
        };
      }
    ).roasts.edges[0]?.node;

    // Batch 01: first crack 9:10 (550s), drop 10:24 (624s), 600 g in / 512 g out.
    expect(node?.batch).toBe("01");
    expect(node?.developmentSeconds).toBe(74);
    expect(node?.totalSeconds).toBe(624);
    expect(node?.dtrPct).toBeCloseTo(11.86, 2);
    expect(node?.weightLossPct).toBeCloseTo(14.67, 2);
  });

  it("filters by lot slug and reports both counts", async () => {
    const result = await run(
      `query ($filter: RoastFilter) {
         roasts(filter: $filter, first: 50) {
           totalCount
           unfilteredCount
           edges { node { greenLot { slug } } }
         }
       }`,
      { filter: { lotSlugs: ["kenya-kiambu-aa"] } },
    );

    const roasts = (
      result.data as {
        roasts: {
          totalCount: number;
          unfilteredCount: number;
          edges: { node: { greenLot: { slug: string } } }[];
        };
      }
    ).roasts;

    expect(roasts.totalCount).toBe(3);
    expect(roasts.unfilteredCount).toBe(14);
    expect(
      roasts.edges.every((e) => e.node.greenLot.slug === "kenya-kiambu-aa"),
    ).toBe(true);
  });

  it("paginates without repeating a node", async () => {
    const page1 = queryRoasts({ first: 5 });
    const page2 = queryRoasts({ first: 5, after: page1.pageInfo.endCursor });

    const ids1 = page1.edges.map((e) => e.node.id);
    const ids2 = page2.edges.map((e) => e.node.id);

    expect(page1.pageInfo.hasNextPage).toBe(true);
    expect(ids2).toHaveLength(5);
    expect(ids1.some((id) => ids2.includes(id))).toBe(false);
  });

  it("returns every entity logRoast touched, with server-owned stock", async () => {
    resetDb();
    const before = queryRoasts({ first: 1 }).unfilteredCount;
    const lot = (
      await run(`query { greenLots { id name remainingGrams } }`)
    ).data as { greenLots: { id: string; remainingGrams: number }[] };

    const target = lot.greenLots[0];
    expect(target).toBeDefined();
    const openingStock = target!.remainingGrams;

    const payload = logRoast({
      greenLotId: target!.id,
      roasterId: "roaster-1",
      roastDate: "2026-08-02",
      greenInGrams: 600,
    });

    expect(payload.roast.status).toBe("DRAFT");
    expect(payload.greenLot.remainingGrams).toBe(openingStock - 600);
    expect(payload.roaster?.id).toBe("roaster-1");
    expect(payload.createdWorkItem?.kind).toBe("ADD_DETAILS");
    expect(queryRoasts({ first: 1 }).unfilteredCount).toBe(before + 1);
  });

  it("refuses to delete a roaster that has roasts attached", async () => {
    const result = await run(
      `mutation ($id: ID!) { deleteRoaster(id: $id) { deletedRoasterId } }`,
      { id: "roaster-1" },
    );

    expect(result.errors?.[0]?.message).toMatch(/retire it/i);
  });

  it("deletes an unused roaster", async () => {
    const result = await run(
      `mutation ($id: ID!) { deleteRoaster(id: $id) { deletedRoasterId } }`,
      { id: "roaster-2" },
    );

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      deleteRoaster: { deletedRoasterId: "roaster-2" },
    });
  });

  it("validates the seed's own selection sets against the SDL", () => {
    const errors = validate(
      schema,
      parse(`query { workItems { kind note roast { batch } } }`),
    );
    expect(errors).toEqual([]);
  });
});

/**
 * ΔBT evidence.
 *
 * Batch 10 is the only planned roast in the seed (fruity black, 600 g) and it
 * is approved, so a fruity-black comparison finds exactly it and an omni one
 * finds nothing. That asymmetry is the point: evidence is scarce by default.
 */
describe("observed ΔBT evidence", () => {
  const evidenceFor = async (
    cupGoal: string,
    machineBatchProfileId = "Kaleido M10:600",
  ) =>
    (
      (
        await run(
          `query ($g: CupGoal!, $p: ID!) {
           observedDeltaBt(cupGoal: $g, machineBatchProfileId: $p) {
             excludedCount
             approved { n uniqueCoffeeCount values median }
             rejectedUnder { n values }
             rejectedOver { n values }
           }
           }`,
          { g: cupGoal, p: machineBatchProfileId },
        )
      ).data as {
        observedDeltaBt: {
          excludedCount: number;
          approved: { n: number; uniqueCoffeeCount: number; values: number[]; median: number | null };
          rejectedUnder: { n: number; values: number[] };
          rejectedOver: { n: number; values: number[] };
        };
      }
    ).observedDeltaBt;

  it("finds the one planned, approved roast for its own goal", async () => {
    const evidence = await evidenceFor("FRUITY_BLACK");
    // Batch 10: FC 196°C, drop 201°C.
    expect(evidence.approved).toMatchObject({
      n: 1,
      uniqueCoffeeCount: 1,
      values: [5],
      median: 5,
    });
  });

  it("finds nothing for a goal nothing was planned against", async () => {
    const evidence = await evidenceFor("OMNI");
    expect(evidence.approved.n).toBe(0);
    expect(evidence.rejectedUnder.n).toBe(0);
    expect(evidence.rejectedOver.n).toBe(0);
  });

  it("does not pool across batch profiles", async () => {
    // The same goal on a profile nothing was roasted on.
    expect((await evidenceFor("FRUITY_BLACK", "Kaleido M10:1000")).approved.n).toBe(0);
  });

  it("does not pool two machines that happen to share a batch size", async () => {
    // The bug this replaced: candidates were built from greenInGrams, so a
    // Probat P12 roast at 600 g pooled with a Kaleido M10 roast at 600 g and
    // their probe readings averaged together. Invisible only because the demo
    // data never left the M10.
    expect((await evidenceFor("FRUITY_BLACK", "Probat P12:600")).approved.n).toBe(0);
  });
});
