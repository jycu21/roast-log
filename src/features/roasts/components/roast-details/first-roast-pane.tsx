import { useSearch } from "@tanstack/react-router";
import { useQuery } from "@apollo/client/react";
import { RoastListQuery } from "../../graphql/roasts.graphql";
import { toRoastFilter, toRoastSort } from "../../lib/roast-filter";
import { RoastDetails } from "./roast-details";

/**
 * The pane with no roast in the URL.
 *
 * The design's `sel` falls back to `rows[0]`, so the pane is never blank while
 * the log has rows — you always land on the newest roast. Reproduced here by
 * reading the first edge of the same list the table renders.
 *
 * Variables match the table's exactly, so this is a cache read rather than a
 * second network request.
 */
export function FirstRoastPane() {
  const search = useSearch({ from: "/roasts" });
  const { data } = useQuery(RoastListQuery, {
    variables: {
      filter: toRoastFilter(search),
      sort: toRoastSort(search),
      first: 25,
    },
  });

  const first = data?.roasts.edges[0]?.node;

  if (!first) {
    return (
      <div className="flex flex-col gap-2 px-6 py-10 lg:pr-10 lg:pl-6.5">
        <span className="text-9 font-semibold tracking-caps-lg uppercase text-muted">
          Selected roast
        </span>
        <span className="text-15 text-dim">Nothing selected.</span>
      </div>
    );
  }

  return <RoastDetails roastId={first.id} />;
}
