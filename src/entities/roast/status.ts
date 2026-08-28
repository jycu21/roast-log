/**
 * Roast status vocabulary.
 *
 * Deliberately hand-written rather than imported from src/gql: entities/ sits
 * below the generated layer (§2 boundary rules), and this table carries display
 * decisions the schema has no opinion about. `RoastStatusValue` is asserted
 * against the generated enum in features/roasts, so drift fails typecheck.
 */
export const ROAST_STATUSES = [
  "DRAFT",
  "RESTING",
  "READY",
  "CUPPED",
  "ABORTED",
] as const;

export type RoastStatusValue = (typeof ROAST_STATUSES)[number];

export interface RoastStatusMeta {
  label: string;
  /** Second line under the label in the table's status column. */
  hint: string;
  /** Tailwind text colour class — the tokens are defined in index.css. */
  colorClass: string;
}

export const ROAST_STATUS_META: Record<RoastStatusValue, RoastStatusMeta> = {
  DRAFT: {
    label: "Draft",
    hint: "Needs details",
    colorClass: "text-status-draft",
  },
  RESTING: {
    label: "Resting",
    hint: "Degassing",
    colorClass: "text-status-resting",
  },
  READY: {
    label: "Ready",
    hint: "Cup this week",
    colorClass: "text-status-ready",
  },
  CUPPED: { label: "Cupped", hint: "Scored", colorClass: "text-status-cupped" },
  ABORTED: {
    label: "Aborted",
    hint: "Terminated early",
    colorClass: "text-status-draft",
  },
};

/** Slug form used in URL filters: `?status=draft,ready`. */
export const toStatusSlug = (status: RoastStatusValue): string =>
  status.toLowerCase();

export function fromStatusSlug(slug: string): RoastStatusValue | undefined {
  const upper = slug.toUpperCase();
  return ROAST_STATUSES.find((status) => status === upper);
}
