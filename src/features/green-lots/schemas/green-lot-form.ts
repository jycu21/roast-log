import { z } from "zod";
import {
  CONFIDENCES,
  HEAT_TOLERANCES,
} from "../../../entities/green-lot/heat-tolerance";

/**
 * The green lot sheet's form contract.
 *
 * Optional text fields coerce "" to undefined rather than sending empty
 * strings: the API distinguishes "not recorded" (null) from "recorded as
 * blank", and a form that sends "" for every untouched field erases that
 * distinction on the first save.
 */
const optionalText = z
  .string()
  .trim()
  .transform((value) => (value === "" ? undefined : value))
  .optional();

/**
 * A numeric field the user types as free text.
 *
 * Blank stays blank — `undefined`, not 0 — so an unmeasured lot is not
 * recorded as weighing nothing.
 */
const optionalNumberText = (message: string) =>
  z
    .string()
    .trim()
    .transform((value) => (value === "" ? undefined : value))
    .optional()
    .refine(
      (value) => value === undefined || Number.isFinite(Number(value)),
      message,
    );

export const greenLotFormSchema = z.object({
  name: z.string().trim().min(1, "A lot needs a name."),
  origin: optionalText,
  producer: optionalText,
  variety: optionalText,
  altitude: optionalText,
  // Zod 4 — on v3 this is z.string().date(). See §11.
  arrivalDate: z.union([z.iso.date(), z.literal("")]).optional(),
  process: optionalText,
  // No stock field. The design's own hint says "Weights and stock come later —
  // this is the reference record", and `GreenLotInput.remainingGrams` is
  // optional, so leaving it out preserves whatever the server holds rather
  // than zeroing it on every save.

  /**
   * Measured properties. Text in the form, numbers on the wire — the inputs
   * are mono and free-typed, and an empty box must stay "not measured" rather
   * than becoming 0, which would read as a real (and absurd) reading.
   */
  density: optionalNumberText("Density is a whole number of g/L."),
  moisture: optionalNumberText("Moisture is a percentage, e.g. 10.4."),

  heatTolerance: z.enum(HEAT_TOLERANCES),
  toleranceConfidence: z.enum(CONFIDENCES),
});

export type GreenLotFormValues = z.input<typeof greenLotFormSchema>;
export type GreenLotFormOutput = z.output<typeof greenLotFormSchema>;
