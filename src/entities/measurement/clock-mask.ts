/**
 * Typing a roast time.
 *
 * The field accepts DIGITS and renders `m:ss`. Nobody types a colon, and
 * nobody should have to: `452` is 4:52 and `105` is 1:05.
 *
 * THIS EXISTS BECAUSE THE OLD FIELD FAILED SILENTLY. `parseClock` only accepts
 * a strict `m:ss`, so typing `452` parsed to `undefined` and the roast saved
 * with a NULL first crack — no error, no complaint, and the number simply gone.
 *
 * MINUTES FILL FIRST, which is a deliberate choice and not the stopwatch
 * convention:
 *
 *     4     → 4:00
 *     45    → 4:50
 *     452   → 4:52
 *     1015  → 10:15
 *
 * The boundary between minutes and seconds SHIFTS rather than being fixed at
 * two digits from the right, which is what lets both `452` (4:52) and `461`
 * (46:10) work: the seconds can never read 60 or more, so a digit that would
 * push them there belongs to the minutes instead.
 *
 * ------------------------------------------------------------------------
 * A NOTE ON THE HAZARD THIS FILE IS WRITTEN AROUND.
 *
 * `docs/HANDOFF.md` §6 records a bug that cost real time: a controlled input
 * backed by PARSED bounds reformatted itself between keystrokes, so typing "3"
 * into a Maillard box produced "3–3" before the second character landed.
 *
 * The defence here is that the DIGIT STRING is the state and the `m:ss` text is
 * only ever a rendering of it. Nothing parses the rendered form back into
 * bounds mid-keystroke, so there is no round trip to disagree with itself.
 * ------------------------------------------------------------------------
 */

/** Three digits of minutes and two of seconds — `parseClock`'s own ceiling. */
export const MAX_CLOCK_DIGITS = 5;

/** Everything that is not a digit, discarded. Colons included. */
export const clockDigits = (value: string): string =>
  value.replace(/\D/g, "").slice(0, MAX_CLOCK_DIGITS);

/**
 * Split a digit run into minutes and seconds, minutes first.
 *
 * One digit is a whole number of minutes. Two digits are minutes plus the TENS
 * of seconds — which is why `45` is 4:50 and not 0:45. Beyond that the seconds
 * claim the last two digits, unless doing so would read 60 or more, in which
 * case the boundary moves left and the extra digit joins the minutes.
 */
export const splitClockDigits = (
  digits: string,
): { minutes: string; seconds: string } | null => {
  if (digits === "") return null;

  if (digits.length === 1) return { minutes: digits, seconds: "00" };

  if (digits.length === 2) {
    // The second digit is tens-of-seconds when it can be. When it cannot —
    // "46" has no reading as 4 minutes and 60 seconds — both digits are
    // minutes, which is how a 46-minute time stays reachable at all.
    const tens = Number(digits[1]);
    return tens <= 5
      ? { minutes: digits.slice(0, 1), seconds: `${digits[1]}0` }
      : { minutes: digits, seconds: "00" };
  }

  const trailing = digits.slice(-2);
  if (Number(trailing) <= 59)
    return { minutes: digits.slice(0, -2), seconds: trailing };

  // The last two digits cannot be seconds, so only the final one is — as tens,
  // which it can only be if it is 5 or less. "461" reads 46:10; "999" reads as
  // nothing at all, and saying so is what stops the field rendering 99:90.
  const last = digits.slice(-1);
  if (Number(last) <= 5)
    return { minutes: digits.slice(0, -1), seconds: `${last}0` };

  return null;
};

/**
 * A digit run as `m:ss`. Empty in, empty out — never `0:00`.
 *
 * Also empty for a run with no valid reading, though the input layer refuses
 * those before they land, so the field never holds one.
 */
export const maskClock = (digits: string): string => {
  const split = splitClockDigits(digits);
  return split === null ? "" : `${Number(split.minutes)}:${split.seconds}`;
};

/** What the box should show for whatever the user just typed. */
export const maskClockInput = (value: string): string =>
  maskClock(clockDigits(value));

/**
 * Delete one digit — and keep deleting until the display actually moves.
 *
 * Minutes-first means several digit runs render identically: `100`, `10` and
 * `1` are all "1:00". Popping a single digit would leave the box looking
 * untouched, so a backspace would appear to do nothing twice in a row before
 * the field finally cleared. Every press has to be visible, so this pops until
 * the rendering changes or nothing is left.
 */
export const popClockDigit = (digits: string): string => {
  const before = maskClock(digits);
  let next = digits.slice(0, -1);
  while (next !== "" && maskClock(next) === before) next = next.slice(0, -1);
  return next;
};

/**
 * Add one typed digit.
 *
 * Refused rather than rendered when there is no valid reading: a third 9 into
 * "99" cannot mean anything, because 99:90 is not a time. The field keeps what
 * it had and the keystroke is dropped.
 */
export const appendClockDigit = (digits: string, digit: string): string => {
  if (!/^\d$/.test(digit)) return digits;
  if (digits.length >= MAX_CLOCK_DIGITS) return digits;
  const next = digits + digit;
  return splitClockDigits(next) === null ? digits : next;
};

/**
 * Digits out of an arbitrary string — a paste, or a value from the server.
 *
 * THE PADDING IS LOSSY, which is the trap this function exists beside. "4"
 * renders as "4:00", whose digits are "400"; reading them back gives a
 * three-digit buffer where the user typed one, and the next keystroke then
 * produces 40:05 instead of 4:50. So this is for values arriving from OUTSIDE
 * the field — a paste, or `formatClock` output, both of which are canonical —
 * and never for re-reading the field's own display between keystrokes. Typing
 * goes through `appendClockDigit` against explicit state.
 *
 * Trailing digits are dropped until what remains can be read as a time, so a
 * pasted "99999" yields the longest prefix that means something.
 */
export const coerceClockDigits = (value: string): string => {
  let digits = clockDigits(value);
  while (digits !== "" && splitClockDigits(digits) === null)
    digits = digits.slice(0, -1);
  return digits;
};

/**
 * Reconcile a browser edit of a masked controlled input with the shortest
 * digit sequence that represents its current display. This prevents display
 * padding such as the zeroes in `4:00` from becoming user-entered digits.
 */
export const nextClockDigits = (
  currentRenderedDigits: string,
  nextValue: string,
): string => {
  if (nextValue === "") return "";

  const currentDisplay = maskClock(currentRenderedDigits);
  const currentVisibleDigits = clockDigits(currentDisplay);

  let logicalDigits = currentRenderedDigits;
  while (
    logicalDigits.length > 0 &&
    maskClock(logicalDigits.slice(0, -1)) === currentDisplay
  ) {
    logicalDigits = logicalDigits.slice(0, -1);
  }

  const editedDigits = clockDigits(nextValue);
  if (editedDigits.length < currentVisibleDigits.length) {
    return popClockDigit(logicalDigits);
  }

  if (editedDigits.length > currentVisibleDigits.length) {
    return editedDigits
      .slice(currentVisibleDigits.length)
      .split("")
      .reduce(appendClockDigit, logicalDigits);
  }

  return logicalDigits;
};
