import {
  logRoast,
  queryProcessVocabulary,
  queryRoast,
  queryRoastFilterFacets,
  queryRoasts,
  queryTastingNoteVocabulary,
  queryWorkItems,
  nextBatchNumber,
  recordCupping,
  updateRoast,
  type RoastFilterArgs,
  type RoastSortArgs,
} from "../db";
import type { CupValues } from "../../features/cupping/lib/sca-score";

export const roastResolvers = {
  roasts: (args: {
    filter?: RoastFilterArgs | null;
    sort?: RoastSortArgs | null;
    first?: number | null;
    after?: string | null;
  }) => queryRoasts(args),

  roast: (args: { id: string }) => queryRoast(args.id),

  workItems: () => queryWorkItems(),
  roastFilterFacets: () => queryRoastFilterFacets(),
  tastingNoteVocabulary: () => queryTastingNoteVocabulary(),
  processVocabulary: () => queryProcessVocabulary(),
  nextBatch: () => nextBatchNumber(),

  logRoast: (args: { input: Parameters<typeof logRoast>[0] }) =>
    logRoast(args.input),

  updateRoast: (args: { input: { id: string } & Record<string, unknown> }) =>
    updateRoast(args.input),

  recordCupping: (args: {
    input: {
      roastId: string;
      score: CupValues;
      notes?: string | null;
      tastingNotes?: string[] | null;
    };
  }) => recordCupping(args.input),
};
