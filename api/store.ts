/**
 * The relational store a repository is written against, once.
 *
 * Node runs it on node:sqlite and the Worker on D1. Older repositories exist in
 * a copy per runtime; a repository written against this interface does not.
 */

export type SqlValue = string | number | null;

export interface Statement {
  readonly sql: string;
  readonly values: readonly SqlValue[];
}

export const sql = (text: string, ...values: SqlValue[]): Statement => ({ sql: text, values });

export interface Store {
  all<T>(statement: Statement): Promise<T[]>;
  first<T>(statement: Statement): Promise<T | null>;
  /** Every statement commits, or none does. */
  batch(statements: readonly Statement[]): Promise<void>;
}
