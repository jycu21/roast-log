export const all = async <T>(
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<T[]> =>
  (await db.prepare(sql).bind(...values).all<T>()).results;

export const first = async <T>(
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<T | null> => db.prepare(sql).bind(...values).first<T>();

export const run = (
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<D1Result> => db.prepare(sql).bind(...values).run();

export const statement = (
  db: D1Database,
  sql: string,
  ...values: unknown[]
): D1PreparedStatement => db.prepare(sql).bind(...values);

/**
 * A guard makes a false precondition violate atomic_guards.ok = 1. D1 then
 * rolls back the complete batch instead of committing the remaining writes.
 */
export const guard = (
  db: D1Database,
  id: string,
  conditionSql: string,
  ...values: unknown[]
): [D1PreparedStatement, D1PreparedStatement] => [
  statement(
    db,
    `INSERT INTO atomic_guards (id, ok)
     SELECT ?, CASE WHEN (${conditionSql}) THEN 1 ELSE 0 END`,
    id,
    ...values,
  ),
  statement(db, "DELETE FROM atomic_guards WHERE id = ?", id),
];

export const changed = (result: D1Result): number => result.meta.changes ?? 0;
