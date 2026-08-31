import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { RoastDetails } from "../../features/roasts/components/roast-details/roast-details";

export const Route = createFileRoute("/roasts/$roastId/review")({
  component: FullRoastRecord,
});

function FullRoastRecord() {
  const { roastId } = Route.useParams();
  return (
    <>
      <Link
        to="/roasts/$roastId"
        params={{ roastId }}
        search={true}
        className="mb-8 flex w-max items-center gap-2 text-12 text-muted hover:text-brown-dark"
      >
        <ArrowLeft size={16} aria-hidden />
        Back to roast log
      </Link>
      <RoastDetails roastId={roastId} />
    </>
  );
}
