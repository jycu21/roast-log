import { createFileRoute } from "@tanstack/react-router";
import { Worklist } from "../features/worklist/components/worklist";

/**
 * §2's feature list omits `worklist/` while §8's build order includes it as
 * step 4. Read as a feature: the four tabs are the four features, and the
 * worklist is one of the four tabs.
 */
export const Route = createFileRoute("/worklist")({
  component: Worklist,
});
