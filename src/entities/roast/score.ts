/**
 * Cupping-score presentation.
 *
 * 87 is the keep line — the design exposed it as a tunable prop, and it is the
 * one number that changes what the table means, so it lives here rather than
 * being repeated as a literal in three components.
 */
export const KEEP_THRESHOLD = 87;

/** Below this a batch reads as a miss rather than a merely lower score. */
export const MISS_THRESHOLD = 84;

export function scoreColorClass(
  score: number | null | undefined,
  keepThreshold = KEEP_THRESHOLD,
): string {
  if (score == null) return "text-faint";
  if (score >= keepThreshold) return "text-brass";
  if (score < MISS_THRESHOLD) return "text-dim";
  return "text-ink";
}
