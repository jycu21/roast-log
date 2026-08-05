import { ApolloClient, HttpLink, from } from "@apollo/client";
// NOTE (§3): in Apollo Client 4 the React bindings live in
// '@apollo/client/react'. `ApolloProvider` is NOT exported from
// '@apollo/client' — main.tsx imports it from the react entry point.
import { cache } from "./cache";
import { errorLink } from "./error-link";
import { env } from "../config/env";

const httpLink = new HttpLink({ uri: env.VITE_GRAPHQL_URL });

export const apolloClient = new ApolloClient({
  link: from([errorLink, httpLink]),
  cache,
  devtools: { enabled: import.meta.env.DEV },
});
