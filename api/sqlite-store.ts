import { DatabaseSync } from "node:sqlite";
import type { Statement, Store } from "./store";

export const createSqliteStore = (database: DatabaseSync): Store => ({
  all: async <T>({ sql, values }: Statement) =>
    database.prepare(sql).all(...values) as unknown as T[],
  first: async <T>({ sql, values }: Statement) =>
    (database.prepare(sql).get(...values) as T | undefined) ?? null,
  batch: async (statements) => {
    database.exec("BEGIN IMMEDIATE");
    try {
      for (const { sql, values } of statements) database.prepare(sql).run(...values);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  },
});

/** The Node side of a forward-only column migration; the Worker's is a SQL file. */
/** Drops a column a database made before it went away may still have. True when it dropped one. */
export const dropColumnIfPresent = (database: DatabaseSync, table: string, column: string): boolean => {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
  if (!columns.some((c) => c.name === column)) return false;
  database.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  return true;
};

export const addColumnIfMissing = (
  database: DatabaseSync,
  table: string,
  column: string,
  alterSql: string,
): boolean => {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
  if (columns.some((c) => c.name === column)) return false;
  database.exec(alterSql);
  return true;
};
