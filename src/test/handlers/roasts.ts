import {
  logRoast,
  queryProcessVocabulary,
  queryRoast,
  queryRoastFilterFacets,
  queryRoasts,
  queryTastingNoteVocabulary,
  queryWorkItems,
  queryAttention,
  queryObservedDeltaBt,
  nextBatchNumber,
  recordCupping,
  updateRoast,
  saveRoastPlan,
  clearRoastPlan,
  setRoastExecution,
  setAdvisorState,
  type RoastFilterArgs,
  type RoastSortArgs,
} from "../db";
import type { CupValues } from "../../features/cupping/lib/sca-score";
import type { OutcomeValue } from "../../entities/roast/outcome";
import type { RoastExecutionValue } from "../../entities/roast/execution";
import type { AdvisorStateValue } from "../../features/roasts/lib/advisor";

export const roastResolvers = {
  roasts: (args: {
    filter?: RoastFilterArgs | null;
    sort?: RoastSortArgs | null;
    first?: number | null;
    after?: string | null;
  }) => queryRoasts(args),

  roast: (args: { id: string }) => queryRoast(args.id),

  workItems: () => queryWorkItems(),
  attention: () => queryAttention(),

  observedDeltaBt: (args: Parameters<typeof queryObservedDeltaBt>[0]) =>
    queryObservedDeltaBt(args),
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
      primaryOutcome: OutcomeValue;
      secondaryOutcome?: OutcomeValue | null;
      versusPrevious?: "BETTER" | "SAME" | "WORSE" | null;
    };
  }) => recordCupping(args.input),

  saveRoastPlan: (args: { input: Parameters<typeof saveRoastPlan>[0] }) =>
    saveRoastPlan(args.input),

  clearRoastPlan: (args: { roastId: string }) => clearRoastPlan(args.roastId),

  setRoastExecution: (args: {
    input: { roastId: string; execution: RoastExecutionValue };
  }) => setRoastExecution(args.input),

  setAdvisorState: (args: {
    input: { roastId: string; state: AdvisorStateValue };
  }) => setAdvisorState(args.input),
};
