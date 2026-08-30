import { describe, expect, it } from "vitest";

import {
  planTimingSave,
  refusedTimings,
  timingRefusalNotice,
  type TimingEdit,
} from "./timing-save-plan";

/**
 * The decision that has to be made BEFORE anything is written.
 *
 * Every case below is really the same question asked twice: can this offset
 * become a moment somebody could have observed? When the answer is no, the
 * answer must be "no" — not a moment invented to make the save go through.
 */

const CHARGE_AT = "2026-08-30T10:00:00.000Z";

/** The plan for a single edit, with the "it produced one" check done once. */
const mustPlan = (
  ...args: Parameters<typeof planTimingSave>
): readonly [ReturnType<typeof planTimingSave>[number]] => {
  const plan = planTimingSave(...args);
  expect(plan).toHaveLength(1);
  return [plan[0]!];
};

const edit = (over: Partial<TimingEdit> = {}): TimingEdit => ({
  key: "firstCrackSeconds",
  milestone: "FIRST_CRACK_START",
  label: "First crack",
  changed: true,
  desired: 545,
  existing: {
    id: "event-fc",
    atSeconds: 532,
    captureSource: "LEGACY_UNVERIFIED",
  },
  ...over,
});

describe("with no observed charge", () => {
  it("refuses a replacement rather than inventing when the roast started", () => {
    const [operation] = mustPlan([edit()], null);
    expect(operation).toEqual({
      edit: expect.objectContaining({ key: "firstCrackSeconds" }),
      kind: "REFUSED_NO_CHARGE",
      seconds: 545,
    });
  });

  it("refuses a first entry on a roast that had no timing at all", () => {
    const [operation] = mustPlan([edit({ existing: null })], null);
    expect(operation.kind).toBe("REFUSED_NO_CHARGE");
  });

  it("still allows an offset to be REMOVED, which asserts nothing", () => {
    const [operation] = mustPlan([edit({ desired: null })], null);
    expect(operation).toEqual({
      edit: expect.objectContaining({ key: "firstCrackSeconds" }),
      kind: "RETRACT",
      eventId: "event-fc",
    });
  });

  it("leaves an untouched field alone", () => {
    const [operation] = mustPlan([edit({ changed: false })], null);
    expect(operation.kind).toBe("UNCHANGED");
  });

  it("treats a value equal to the stored one as no edit at all", () => {
    const [operation] = mustPlan([edit({ desired: 532 })], null);
    expect(operation.kind).toBe("UNCHANGED");
  });

  it("clearing a field that holds nothing is a no-op, not a retraction", () => {
    const [operation] = mustPlan(
      [edit({ desired: null, existing: null })],
      null,
    );
    expect(operation.kind).toBe("UNCHANGED");
  });
});

describe("with an observed charge", () => {
  it("anchors the offset to the moment the roast was actually charged", () => {
    const [operation] = mustPlan([edit()], CHARGE_AT);
    expect(operation).toEqual({
      edit: expect.objectContaining({ key: "firstCrackSeconds" }),
      kind: "REPLACE",
      seconds: 545,
      // 10:00:00 + 545 s
      occurredAt: "2026-08-30T10:09:05.000Z",
      // A legacy offset is replaced, never corrected: correcting would carry
      // its unverified classification onto a value somebody just stated.
      correctEventId: null,
    });
  });

  it("corrects an already-attested observation in place", () => {
    const [operation] = mustPlan(
      [edit({ existing: { id: "event-fc", atSeconds: 532, captureSource: "CAPTURED_LIVE" } })],
      CHARGE_AT,
    );
    expect(operation).toMatchObject({ kind: "REPLACE", correctEventId: "event-fc" });
  });

  it("refuses nothing", () => {
    expect(refusedTimings(planTimingSave([edit()], CHARGE_AT))).toEqual([]);
  });
});

describe("what the operator is told", () => {
  const drop = edit({
    key: "dropSeconds",
    milestone: "DROP",
    label: "Drop",
    desired: 595,
  });

  it("says nothing when nothing was refused", () => {
    expect(timingRefusalNotice(planTimingSave([edit()], CHARGE_AT))).toBeNull();
    expect(timingRefusalNotice(planTimingSave([edit({ changed: false })], null))).toBeNull();
  });

  it("names one refused field in the singular", () => {
    expect(timingRefusalNotice(planTimingSave([edit()], null))).toBe(
      "First crack wasn't saved. This roast has no observed Charge time, so this " +
        "timing can't be replaced without inventing when the roast started. " +
        "Everything else was saved.",
    );
  });

  it("names both refused fields in the plural", () => {
    expect(timingRefusalNotice(planTimingSave([edit(), drop], null))).toBe(
      "First crack and Drop weren't saved. This roast has no observed Charge " +
        "time, so these timings can't be replaced without inventing when the " +
        "roast started. Everything else was saved.",
    );
  });

  it("never tells somebody to run a live session for a finished roast", () => {
    const notice = timingRefusalNotice(planTimingSave([edit(), drop], null))!;
    expect(notice).not.toMatch(/run sheet/i);
    // And never claims the whole save failed, because it did not.
    expect(notice).not.toMatch(/save failed/i);
  });
});
