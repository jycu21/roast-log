import { describe, expect, it } from "vitest";
import { buildSchema, graphql as executeGraphQL, validate, parse } from "graphql";
import schemaSource from "../../schema.graphql?raw";
import { roastResolvers } from "./handlers/roasts";
import { greenLotResolvers } from "./handlers/green-lots";
import { roasterResolvers } from "./handlers/roasters";
import { logRoast, queryRoasts, resetDb, restLots } from "./db";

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
           edges { node { greenLot { name } } }
         }
       }`,
      { filter: { lotSlugs: ["kenya-kiambu-aa"] } },
    );

    const roasts = (
      result.data as {
        roasts: {
          totalCount: number;
          unfilteredCount: number;
          edges: { node: { greenLot: { name: string } } }[];
        };
      }
    ).roasts;

    expect(roasts.totalCount).toBe(3);
    expect(roasts.unfilteredCount).toBe(14);
    // The FILTER still takes a slug; the roast's lot no longer publishes one
    // over GraphQL, because lot identity is REST's — so this asserts on what
    // the board can still see.
    expect(
      roasts.edges.every((e) => e.node.greenLot.name === "Kenya Kiambu AA"),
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
    // Stock comes from the lot authority — REST over the same store — rather
    // than from GraphQL, which no longer carries inventory.
    const target = restLots().lots[0];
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
