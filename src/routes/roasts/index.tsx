import { Navigate, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/roasts/")({
  component: () => <Navigate to="/" replace />,
});
