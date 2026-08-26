import { buildSchema, graphql as executeGraphQL } from "graphql";
import { graphql as mswGraphQL, HttpResponse } from "msw";
import schemaSource from "../../../schema.graphql?raw";
import { roastResolvers } from "./roasts";
import { greenLotResolvers } from "./green-lots";
import { roasterResolvers } from "./roasters";
import { restHandlers } from "./rest";

/**
 * One handler, executing real GraphQL against the checked-in SDL.
 *
 * The obvious alternative — a `graphql.query('RoastList', …)` stub per
 * operation — breaks the moment a component asks for a field the stub forgot,
 * and it silently keeps passing when a query drifts from the schema. Executing
 * the schema means a selection set that does not typecheck against
 * `schema.graphql` fails here too, which is the whole point of having the
 * contract checked in.
 *
 * Per-domain resolver maps still live in their own files so a feature's mock
 * surface is findable (§2's `test/handlers/roasters.ts`).
 *
 * This is a development and test convenience. It is not an API and it is not
 * security for anything deployed (§3, §11).
 */
const schema = buildSchema(schemaSource);

const rootValue = {
  ...roastResolvers,
  ...greenLotResolvers,
  ...roasterResolvers,
};

export const handlers = [
  // REST first: MSW matches in order, and these are specific paths.
  ...restHandlers,
  mswGraphQL.operation(async ({ query, variables, operationName }) => {
    const result = await executeGraphQL({
      schema,
      source: query,
      rootValue,
      variableValues: variables,
      operationName: operationName ?? undefined,
    });

    return HttpResponse.json(result);
  }),
];
