import type { DescriptiveSensoryResult } from "../../../entities/roast/sensory-outcome";
import type { RecordCuppingRequest } from "../../../shared/api/contracts";

/**
 * What a recorded cupping says about the cup, in the durable sensory model.
 *
 * ONE DERIVATION, in one place. The SCA sheet and the empirical descriptive
 * record are the same tasting seen twice — the sheet is how the operator enters
 * it, `DescriptiveSensoryResult` is how the system keeps it — and two copies of
 * this mapping would drift into two answers about what was tasted.
 *
 * It carries across only what the sheet actually asked. Sweetness, clarity and
 * roastiness are NOT on the SCA sheet, so they stay null: an unasked question
 * has no answer, and filling one in from a nearby number would invent a
 * measurement.
 */
export const descriptiveFromCupping = (
  input: Pick<
    RecordCuppingRequest,
    "score" | "primaryOutcome" | "secondaryOutcome" | "notes" | "tastingNotes"
  >,
  current: { flavourDescriptors: readonly string[]; notes: string | null },
): DescriptiveSensoryResult => ({
  structuredOutcomes: [
    input.primaryOutcome,
    ...(input.secondaryOutcome ? [input.secondaryOutcome] : []),
  ] as DescriptiveSensoryResult["structuredOutcomes"],
  flavourDescriptors: input.tastingNotes ?? [...current.flavourDescriptors],
  acidity: input.score.acidity,
  sweetness: null,
  bitterness: null,
  body: input.score.body,
  clarity: null,
  roastiness: null,
  aftertaste: input.score.aftertaste,
  notes: input.notes ?? current.notes,
});
