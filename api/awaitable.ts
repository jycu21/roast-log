export type Awaitable<T> = T | Promise<T>;

/** A persistence adapter may be synchronous (local SQLite) or asynchronous (D1). */
export type AwaitableMethods<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Awaitable<R>
    : T[K];
};

/** A durable optimistic-concurrency conflict, without adapter implementation details. */
export class ConcurrentWriteConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConcurrentWriteConflict";
  }
}
