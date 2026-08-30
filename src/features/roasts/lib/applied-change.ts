/**
 * The planner's applied change, in words.
 *
 * The kinds come from the domain's own `AcceptedChange`, which is `{ kind,
 * value }` and open-ended by design. An unrecognised kind prints its own name
 * and its number rather than being swallowed — a change nobody can read is
 * still a change that happened, and hiding it would be worse than an ugly
 * label.
 */
const CHANGE_LABEL: Record<string, (value: number) => string> = {
  CHARGE_DELTA_C: (value) => `Charge ${signed(value)}°C`,
  MAILLARD_DELTA_S: (value) => `Maillard ${signed(value)} s`,
  DEVELOPMENT_DELTA_S: (value) => `Development ${signed(value)} s`,
  DROP_DELTA_C: (value) => `Drop ${signed(value)}°C`,
};

const signed = (value: number): string =>
  value > 0 ? `+${value}` : `${value}`;

export const describeAppliedChange = (change: {
  kind: string;
  value: number;
}): string =>
  CHANGE_LABEL[change.kind]?.(change.value) ??
  `${change.kind} ${signed(change.value)}`;
