import { Link, Outlet, createFileRoute, useChildMatches } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { RoastDetails } from "../../features/roasts/components/roast-details/roast-details";

/**
 * One roast, on its own screen.
 *
 * It replaces the ledger rather than sitting beside it — see the parent route.
 * The back link returns to the log with its filters intact, which is what
 * `search={true}` carries.
 */
export const Route = createFileRoute("/roasts/$roastId")({
  component: SelectedRoast,
});

function SelectedRoast() {
  const { roastId } = Route.useParams();

  // The cupping sheet, run sheet and edit form are child routes and present as
  // their own overlays. Stacking them on top of this page would put two scroll
  // containers and two dimming layers on a phone.
  const hasChild = useChildMatches().length > 0;

  return (
    <>
      <div className={hasChild ? "hidden" : ""}>
        <Link
          to="/roasts"
          search={true}
          className="mb-8 flex w-max items-center gap-2 text-12 text-muted hover:text-brown-dark"
        >
          <ArrowLeft size={16} aria-hidden />
          Back to the log
        </Link>
        <RoastDetails roastId={roastId} />
      </div>
      <Outlet />
    </>
  );
}
