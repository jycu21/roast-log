import { createFileRoute } from "@tanstack/react-router";
import { Home } from "../features/worklist/components/home";

/**
 * Home is the first item in the sidebar and the app's root, so it is the root
 * route rather than a redirect to a sibling. `/worklist` still resolves — see
 * that route — because links to it exist.
 */
export const Route = createFileRoute("/")({
  component: Home,
});
