import type { RoasterControl } from "../../shared/api/contracts";

/**
 * Chart bands for machine controls, shared by the roast chart (x in seconds)
 * and the plan chart (x in step order). One band per control, using the
 * control's own range when it has one.
 */
export interface SettingStep {
  from: number;
  value: number;
}

export interface Band {
  control: RoasterControl;
  top: number;
  bottom: number;
  min: number;
  max: number;
  /** One square, in the control's unit. */
  square: number;
}

/** At most ten squares a band: Heat 0 to 100 in steps of 5 shows squares of 10. */
export const squareOf = (span: number, step: number) => {
  let square = step > 0 ? step : span / 10;
  while (span / square > 10) square *= 2;
  return square;
};

/** Bands stacked from `top`: the first is `first` tall, the rest `rest`, `gap` apart. Without a range, the values set one. */
export const bandsOf = (
  controls: readonly RoasterControl[],
  values: readonly (readonly number[])[],
  layout: { top: number; first: number; rest: number; gap: number },
): Band[] => {
  let top = layout.top;
  return controls.map((control, index) => {
    const own = values[index] ?? [];
    const dataMin = own.length === 0 ? 0 : Math.min(...own);
    const dataMax = own.length === 0 ? 1 : Math.max(...own);
    const min = control.min ?? Math.floor((dataMin - control.step) / control.step) * control.step;
    const max = control.max ?? Math.ceil((dataMax + control.step) / control.step) * control.step;
    const height = index === 0 ? layout.first : layout.rest;
    const band = { control, top, bottom: top + height, min, max: max > min ? max : min + 1, square: squareOf(max - min, control.step) };
    top += height + layout.gap;
    return band;
  });
};

export const bandY = (band: Band, value: number) =>
  band.bottom - ((Math.min(band.max, Math.max(band.min, value)) - band.min) / (band.max - band.min)) * (band.bottom - band.top);

/** A held setting as a stepped line, from each step's `from` to the next one's, ending at `end`. */
export const stepPath = (steps: readonly SettingStep[], band: Band, x: (at: number) => number, end: number) => {
  const shown = steps.filter((step) => step.from <= end);
  return shown
    .map((step, index) => {
      const level = bandY(band, step.value).toFixed(1);
      return `${index === 0 ? `M${x(step.from).toFixed(1)} ${level}` : `V${level}`}H${x(shown[index + 1]?.from ?? end).toFixed(1)}`;
    })
    .join("");
};

/**
 * The name the printed sheet uses for a control: Fire for the seeded Heat and
 * Fan for the seeded Air, as on the M10 panel. Null when the sheet uses the
 * control's own name.
 */
export const panelName = (control: Pick<RoasterControl, "id" | "name">, roasterId: string): string | null =>
  control.id === roasterId + ":heat" && control.name === "Heat" ? "Fire"
    : control.id === roasterId + ":air" && control.name === "Air" ? "Fan" : null;

/** The control's name as a band label: unit added unless it is a bare level. */
export const bandLabel = (control: Pick<RoasterControl, "name" | "unit">) =>
  control.unit === "" || control.unit === "level" ? control.name : `${control.name} ${control.unit}`;
