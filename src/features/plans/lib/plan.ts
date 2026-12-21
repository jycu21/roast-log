import type { CheckpointGrid, LotProfile, RoastSummary, Roaster, RunSheetRow, SheetSourceKind } from "../../../shared/api/contracts";
import { shortDay } from "../../../entities/roast-log/display";

/** The roaster the M10 guide presets belong to, by the name the server seeds its controls under. */
const M10_NAME = "Kaleido M10";

export interface GridPreset {
  key: string;
  label: string;
  grid: CheckpointGrid | null;
}

/** BT ↑ 135 to 165 by 5, then 168, 170, 175, 178, 180, 185, 188, 190, 195, 198. */
export const M10_GRID: CheckpointGrid = { pattern: "5-058", startC: 135, endC: 198 };

/** Guide presets for a roaster. Only the M10 has its own; every roaster can use My steps only or a custom range. */
export const gridPresets = (roaster: Pick<Roaster, "name">): GridPreset[] => [
  ...(roaster.name.trim() === M10_NAME ? [
    { key: "m10", label: "M10 · 135–198 °C", grid: M10_GRID },
    { key: "m10-130", label: "M10 · 130–198 °C", grid: { ...M10_GRID, startC: 130 } },
  ] : []),
  { key: "none", label: "My steps only", grid: null },
];

/** The guides a new plan starts with: the M10 preset on the M10, none elsewhere. */
export const defaultGrid = (roaster: Pick<Roaster, "name">): CheckpointGrid | undefined =>
  gridPresets(roaster).find((p) => p.grid !== null)?.grid ?? undefined;

/** Which preset a grid is, or "custom" for any other range. */
export const presetKey = (presets: readonly GridPreset[], grid: CheckpointGrid | undefined): string =>
  grid === undefined ? "none"
    : presets.find((p) => p.grid && p.grid.pattern === grid.pattern && p.grid.startC === grid.startC && p.grid.endC === grid.endC)?.key ?? "custom";

/** Guides only fit a sheet ordered by BT: a time after charge leaves no place to put them. */
export const gridFits = (rows: readonly RunSheetRow[]): boolean =>
  !rows.some((row, i) => row.time.kind === "CLOCK" && !(i === 0 && row.time.seconds === 0));

export type PlanSourceKind = Exclude<SheetSourceKind, "PLAN" | "ROAST">;

export interface PlanSource {
  kind: PlanSourceKind;
  label: string;
  detail: string | null;
  rows: RunSheetRow[];
  chargeC: number | null;
  roastId: string | null;
}

/** What a plan for this roaster and batch size can start from, best first. */
export const planSources = (roaster: Roaster, grams: number, profiles: readonly LotProfile[]): PlanSource[] => {
  const profile = profiles.find((p) => p.roasterId === roaster.id && p.grams === grams);
  const size = roaster.sizes.find((s) => s.grams === grams);
  return [
    ...(profile
      ? [{ kind: "PROFILE" as const, label: `Saved profile for this lot · ${grams} g`, detail: `Saved from ${profile.roastNumber}`, rows: profile.rows, chargeC: profile.chargeC, roastId: profile.roastId }]
      : []),
    ...(size?.rows
      ? [{ kind: "DEFAULT" as const, label: `Roaster default for this size · ${grams} g`, detail: roaster.name, rows: size.rows, chargeC: size.chargeC, roastId: null }]
      : []),
    { kind: "BLANK", label: "Blank sheet", detail: null, rows: [], chargeC: null, roastId: null },
  ];
};

/** A sheet a plan can start from, with the roaster and batch size it sets. */
export interface PlanStart extends PlanSource {
  roasterId: string;
  grams: number;
}

/** Every saved profile of the lot, then every machine default, each on its own roaster and batch size. */
export const planStarts = (roasters: readonly Roaster[], profiles: readonly LotProfile[]): PlanStart[] => {
  const many = roasters.length > 1;
  const name = (id: string) => roasters.find((r) => r.id === id)?.name ?? null;
  return [
    ...[...profiles].sort((a, b) => b.grams - a.grams).map((p) => ({
      kind: "PROFILE" as const, label: `Saved profile for this lot · ${p.grams} g`,
      detail: [`Saved from ${p.roastNumber}`, many ? name(p.roasterId) : null].filter(Boolean).join(" · "),
      rows: p.rows, chargeC: p.chargeC, roastId: p.roastId, roasterId: p.roasterId, grams: p.grams,
    })),
    ...roasters.flatMap((r) => r.sizes.flatMap((size) => (size.rows
      ? [{ kind: "DEFAULT" as const, label: `Roaster default for this size · ${size.grams} g`, detail: r.name, rows: size.rows, chargeC: size.chargeC, roastId: null, roasterId: r.id, grams: size.grams }]
      : []))),
  ];
};

/** The size to plan when none was asked for: a saved profile's, else the roaster's largest. */
export const startingGrams = (roaster: Roaster, profiles: readonly LotProfile[]): number | null =>
  profiles.find((p) => p.roasterId === roaster.id)?.grams ?? roaster.sizes[0]?.grams ?? null;

/** An earlier roast a plan can start from; its sheet, roaster and batch size are fetched when it is picked. */
export interface RoastSource {
  roastId: string;
  number: string;
  label: string;
  detail: string;
  /** A roast of the lot being planned, rather than of another coffee. */
  thisLot: boolean;
}

/** Every finished roast, any roaster or batch size: this lot's first, then the batch size being planned, each newest first. */
export const roastSources = (roasts: readonly RoastSummary[], lotId: string, grams: number | null = null): RoastSource[] =>
  roasts
    .filter((r) => !r.draft)
    .sort((a, b) => Number(b.lotId === lotId) - Number(a.lotId === lotId)
      || (grams === null ? 0 : Number(b.chargeGrams === grams) - Number(a.chargeGrams === grams))
      || Date.parse(b.roastedAt) - Date.parse(a.roastedAt))
    .map((r) => ({
      roastId: r.id,
      number: r.number,
      // The profile it ran (v4.2), so a lot's roasts can be told apart by version.
      label: [r.number, r.planName ?? r.profileName ?? null, shortDay(r.roastDate)].filter(Boolean).join(" · "),
      detail: [
        r.lotId === lotId ? null : r.lotTitle,
        r.chargeGrams === null ? null : `${r.chargeGrams} g`,
        r.score === null ? "Not cupped yet" : `SCA ${r.score.toFixed(2)}`,
      ].filter(Boolean).join(" · "),
      thisLot: r.lotId === lotId,
    }));

/** The word the change templates use for where a sheet came from. Null when there is nothing to compare. */
export const sourceWord = (kind: SheetSourceKind, roastNumber?: string): string | null =>
  ({ PLAN: "plan", PROFILE: "profile", ROAST: roastNumber ?? "previous roast", DEFAULT: "roaster default for this size", BLANK: null })[kind];

/** Charge °C as typed: blank is nothing set. Undefined when it is not a number. */
export const parseCharge = (text: string): number | null | undefined => {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : undefined;
};
