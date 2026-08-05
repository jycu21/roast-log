import { createFileRoute } from "@tanstack/react-router";
import { RoasterTable } from "../../features/roasters/components/roaster-table";

export const Route = createFileRoute("/roasters/")({
  component: RoasterTable,
});
