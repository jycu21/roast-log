import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * There is no home page — the app opens on the worklist, which is the question
 * the user actually has ("what needs doing today?").
 */
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/worklist", replace: true });
  },
});
