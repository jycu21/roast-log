import { createFileRoute } from "@tanstack/react-router";
import { RoasterDetail } from "../../features/roasters/components/roaster-detail";

export const Route = createFileRoute("/roasters/$roasterId")({
  component: RoasterDetailRoute,
});

function RoasterDetailRoute() {
  const { roasterId } = Route.useParams();
  return <RoasterDetail roasterId={roasterId} />;
}
