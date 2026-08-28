/**
 * What to DO at a step, in words.
 *
 * Authored assistance text, keyed by `stepId`. It is not part of the plan and
 * nothing keys off it — a step whose id is not listed here falls back to its
 * own stage name, which is why an unfamiliar machine's sequence still renders.
 *
 * TWO RULES THIS FILE EXISTS TO HOLD.
 *
 * 1. NOTHING HERE MAY READ AS TELEMETRY. The application has no structured
 *    curve and no rate-of-rise series, so a line like "RoR easing step by step;
 *    BT still climbing" describes a reading the screen cannot show and the app
 *    does not have. Every line is written as INTENT — what to aim for, and what
 *    to do if it does not happen — never as an observation being reported back.
 *
 * 2. It advises; it does not instruct the machine. The setpoints beside each
 *    row are the plan's. These sentences say what the step is for.
 */

/** Fallback when a step id carries no authored line. */
export const DEFAULT_STEP_ACTION = "Follow the setpoints for this step.";

export const STEP_ACTIONS: Readonly<Record<string, string>> = {
  s1: "Soak the drum. Do not charge until the reading settles.",
  s2: "Beans in. Air low so the drum keeps its heat.",
  s3: "Heat to full. This is the only place you go to 100.",
  s4: "Note the low point. Everything below is measured from it.",
  s5: "First air step. Give it time to settle before the next one.",
  s6: "Ease heat off the top.",
  s7: "Aim for a steady climb. No corrections here.",
  s8: "Drying is nearly done — watch the colour turn.",
  s9: "Yellow, grassy smell gone. Compare against the plan here.",
  s10: "Sugars start. Air up, heat down, one step at a time.",
  s11: "Aim for easing momentum; keep bead temperature progressing. If it flattens, hold energy rather than cutting.",
  s12: "Smell shifts to bread. Prepare for first crack.",
  s13: "Hold here. Do not cut heat on the clock.",
  s14: "Mark sustained first crack — not the isolated early pops.",
  s15: "Cracks should be running together by now.",
  s16: "Last chance to stretch or shorten development.",
  s17: "Drop and cool hard. Log the numbers off the machine.",
};

export const actionFor = (stepId: string, stage: string): string =>
  STEP_ACTIONS[stepId] ?? (stage ? `${stage}.` : DEFAULT_STEP_ACTION);

/**
 * The standing advice under the sheet.
 *
 * NO RATE-OF-RISE TARGET NUMBERS. The old gates (6–7 at dry end, 3.5–4.5 into
 * first crack) contradicted the sheet's own bead temperatures and were invented
 * — no source in the design, the spec or this repo. Rate of rise stays
 * something to READ on the machine, never an authored target here.
 *
 * Each line is conditional: "if X, do Y". None of them asserts that X is
 * currently happening, because the application cannot know that.
 */
export const RUN_SHEET_RULES: readonly string[] = [
  "Dry end more than 30 s late — hold heat, don't chase it with air.",
  "If momentum collapses into first crack — cracks slow to start — hold energy and airflow. Do not cut on schedule.",
  "If the climb runs hard into first crack, ease energy and raise airflow a step.",
  "Weak, scattered first crack — hold heat 50 for another 20–30 s.",
  "One correction per phase. Wait 20–30 s before you judge it.",
  "Tipping visible — record the observation. Do not infer a control change from it automatically.",
];
