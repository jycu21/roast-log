import { ErrorLink } from "@apollo/client/link/error";
import { CombinedGraphQLErrors, CombinedProtocolErrors } from "@apollo/client";

/**
 * One place that notices a request failed. It deliberately does not swallow
 * anything — errors still reach the component so a route can render its own
 * failure state.
 */
export const errorLink = new ErrorLink(({ error, operation }) => {
  const name = operation.operationName ?? "(anonymous)";

  if (CombinedGraphQLErrors.is(error)) {
    for (const gqlError of error.errors) {
      console.error(
        `[graphql] ${name}: ${gqlError.message}`,
        gqlError.path ? `at ${gqlError.path.join(".")}` : "",
      );
    }
    return;
  }

  if (CombinedProtocolErrors.is(error)) {
    for (const protocolError of error.errors) {
      console.error(`[protocol] ${name}: ${protocolError.message}`);
    }
    return;
  }

  console.error(`[network] ${name}:`, error);
});
