import type { Statement, Store } from "../api/store";

export const createD1Store = (db: D1Database): Store => {
  const prepare = ({ sql, values }: Statement) => db.prepare(sql).bind(...values);
  return {
    all: async <T>(statement: Statement) => (await prepare(statement).all<T>()).results,
    first: <T>(statement: Statement) => prepare(statement).first<T>(),
    batch: async (statements) => {
      if (statements.length > 0) await db.batch(statements.map(prepare));
    },
  };
};
