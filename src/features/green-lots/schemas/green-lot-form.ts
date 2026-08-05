import { z } from "zod";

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

export const greenLotFormSchema = z.object({
  name: z.string().trim().min(1, "A lot needs a name."),
  origin: optionalText,
  producer: optionalText,
  variety: optionalText,
  altitude: optionalText,
  // Zod 4 — on v3 this is z.string().date(). See §11.
  arrivalDate: z.union([z.iso.date(), z.literal("")]).optional(),
  process: optionalText,
  remainingGrams: z
    .union([z.coerce.number().int().min(0), z.literal("")])
    .optional(),
});

export type GreenLotFormValues = z.input<typeof greenLotFormSchema>;
export type GreenLotFormOutput = z.output<typeof greenLotFormSchema>;
