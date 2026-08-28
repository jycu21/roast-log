import type { SourceClassification } from "../../../../shared/api/contracts";
import { SOURCE_LABEL } from "../../lib/source-label";

/**
 * How much a record can be trusted, at a glance.
 *
 * An unknown historical roast must not look identical to trusted real evidence
 * — that is the whole reason this exists. It stays LIGHTWEIGHT: a short token,
 * no sentence, no colour beyond the palette's existing muted/brass split. The
 * explanation belongs on Roast Detail, not in every row of a list.
 */
/** Brass marks evidence; muted marks everything that is not. */
const TONE: Record<SourceClassification, string> = {
  REAL_ARTIFACT: "border-brass text-brass",
  MANUALLY_ATTESTED_REAL: "border-brass text-brass",
  DEMO_FIXTURE: "rule-soft text-dim",
  GENERATED_EXAMPLE: "rule-soft text-dim",
  UNVERIFIED_HISTORICAL: "rule-soft text-muted",
};

export function SourceBadge({
  source,
  className = "",
}: {
  source: SourceClassification;
  className?: string;
}) {
  return (
    <span
      data-source={source}
      className={`shrink-0 border px-1.5 py-0.5 text-8 font-semibold tracking-label uppercase ${TONE[source]} ${className}`}
    >
      {SOURCE_LABEL[source]}
    </span>
  );
}
