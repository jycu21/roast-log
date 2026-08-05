import { render } from "@testing-library/react";
import { ApolloClient, HttpLink } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRouter,
} from "@tanstack/react-router";
import { createCache } from "../shared/apollo/cache";
import { routeTree } from "../routeTree.gen";

/**
 * Renders the real application at a given URL, against the MSW mock API.
 *
 * The whole router is mounted rather than a component in isolation, because the
 * things worth testing here — filters round-tripping through the URL, a modal
 * opening over a list that stays mounted — only exist once routing is real.
 *
 * A fresh cache per render: cache policy is under test elsewhere, and a shared
 * cache would let one test's writes decide another test's assertions.
 */
export function renderApp(initialPath = "/") {
  const client = new ApolloClient({
    link: new HttpLink({ uri: "http://localhost:4000/graphql" }),
    cache: createCache(),
  });

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });

  const result = render(
    <ApolloProvider client={client}>
      <RouterProvider router={router as never} />
    </ApolloProvider>,
  );

  return { ...result, router, client };
}
