import type { SourceClassification } from "../../../entities/roast/source-classification";

/**
 * The five classifications, in a roaster's words.
 *
 * Two lengths because two jobs. The short form is a token in a list of forty
 * rows, where it has to be scannable and out of the way; the long form is what
 * somebody reads when deciding whether to confirm one record.
 *
 * NEITHER IS JARGON. Nothing anywhere shows a person the string
 * UNVERIFIED_HISTORICAL — that is a value the database holds, not a sentence.
 */
export const SOURCE_LABEL: Record<SourceClassification, string> = {
  REAL_ARTIFACT: "Real",
  MANUALLY_ATTESTED_REAL: "Confirmed real",
  DEMO_FIXTURE: "Demo",
  GENERATED_EXAMPLE: "Generated",
  UNVERIFIED_HISTORICAL: "Unverified",
};

export const SOURCE_LONG_LABEL: Record<SourceClassification, string> = {
  REAL_ARTIFACT: "Real artifact",
  MANUALLY_ATTESTED_REAL: "Manually confirmed real",
  DEMO_FIXTURE: "Demo",
  GENERATED_EXAMPLE: "Generated example",
  UNVERIFIED_HISTORICAL: "Unverified history",
};
