import {
  Link,
  Outlet,
  createFileRoute,
  useChildMatches,
} from "@tanstack/react-router";
import { RoastDetails } from "../../features/roasts/components/roast-details/roast-details";

/**
 * The selected roast. A pane beside the table on desktop, a full-screen sheet
 * below `lg` where 460px of column does not exist.
 *
 * Same markup either way — only the wrapper differs, so there is no duplicated
 * DOM and no JavaScript breakpoint detection.
 */
export const Route = createFileRoute("/roasts/$roastId")({
  component: SelectedRoast,
});

function SelectedRoast() {
  const { roastId } = Route.useParams();

  // The cupping sheet and edit form are child routes and present as their own
  // overlays. Stacking them on top of this sheet would put two scroll
  // containers and two dimming layers on a phone.
  const hasChild = useChildMatches().length > 0;

  return (
    <>
      <div
        className={`fixed inset-0 z-40 overflow-y-auto bg-paper lg:static lg:z-auto lg:overflow-visible ${
          hasChild ? "hidden lg:block" : ""
        }`}
      >
        <Link
          to="/roasts"
          search={true}
          className="flex items-center gap-2 rule-b-hair px-6 py-3 text-10 font-semibold tracking-label-lg uppercase text-muted lg:hidden"
        >
          ← Back to the log
        </Link>
        <RoastDetails roastId={roastId} />
      </div>
      <Outlet />
    </>
  );
}
