import { queryGreenLots } from "../db";

/**
 * What is LEFT of the green lot mock.
 *
 * Green lots are a REST/SQLite authority now — identity, origin, process,
 * density, moisture and stock all come from /api/lots, which is the same table
 * the planner reads. The one surviving GraphQL consumer is the Todo board's
 * average-score panel, and migrating the worklist is a separate task.
 */
export const greenLotResolvers = {
  greenLots: () => queryGreenLots(),
};
