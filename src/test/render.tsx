import { render } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRouter,
} from "@tanstack/react-router";
import { routeViewTransition } from "../shared/ui/route-transition";
import { routeTree } from "../routeTree.gen";

/** Mount the real router against the REST handlers installed by test setup. */
export function renderApp(
  initialPath = "/",
  /**
   * Off by default: jsdom has no View Transition API, so only the tests that
   * stand one in — the ones asserting what each snapshot holds — turn it on.
   */
  { viewTransition = false }: { viewTransition?: boolean } = {},
) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
    ...(viewTransition ? { defaultViewTransition: routeViewTransition } : {}),
  });

  const result = render(<RouterProvider router={router as never} />);
  return { ...result, router };
}
