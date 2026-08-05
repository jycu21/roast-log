import { Outlet, createFileRoute } from "@tanstack/react-router";
import { GreenLotTable } from "../../features/green-lots/components/green-lot-table";
import { greenLotSearchSchema } from "../../features/green-lots/schemas/green-lot-search";

/** Same pattern as /roasts: schema on the parent, table in the layout (§4, §5). */
export const Route = createFileRoute("/green-lots")({
  validateSearch: greenLotSearchSchema,
  component: GreenLotsLayout,
});

function GreenLotsLayout() {
  return (
    <>
      <GreenLotTable />
      <Outlet />
    </>
  );
}
