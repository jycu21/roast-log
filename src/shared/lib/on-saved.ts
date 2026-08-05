/**
 * Run `onSuccess` when a mutation resolves, and swallow the rejection when it
 * does not.
 *
 * Apollo rejects `mutate()` on a GraphQL error under the default error policy.
 * The failure is already surfaced through the hook's `error` field, which is
 * what every form here renders — but leaving the promise unhandled produces an
 * unhandled rejection that crashes a test run and pollutes the console in
 * production. Swallowing it HERE, at the call site, is deliberate: the error is
 * displayed, it is simply not thrown twice.
 */
export function onSaved<T>(
  promise: Promise<T>,
  onSuccess: (result: T) => void,
): void {
  void promise.then(onSuccess, () => {
    /* rendered from the mutation's own error state */
  });
}
