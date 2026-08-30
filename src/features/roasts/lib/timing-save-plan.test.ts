import { describe, expect, it } from "vitest";

import { planTimingSave, type TimingEdit } from "./timing-save-plan";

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
    occurredAt: null,
  },
  ...over,
});

describe("with no observed charge", () => {
  it("stores the offset the operator stated, with no invented moment", () => {
    const [operation] = mustPlan([edit()], null);
    expect(operation).toEqual({
      edit: expect.objectContaining({ key: "firstCrackSeconds" }),
      kind: "REPLACE_ELAPSED",
      seconds: 545,
      // A legacy offset is superseded, never corrected: correcting it would
      // carry its unverified classification onto a value just stated.
      correctEventId: null,
    });
    // The operation itself carries no moment at all — not null, not absent-ish,
    // simply not a field it has.
    expect("occurredAt" in operation).toBe(false);
  });

  it("records a first entry on a roast that had no timing at all", () => {
    const [operation] = mustPlan([edit({ existing: null })], null);
    expect(operation).toMatchObject({ kind: "REPLACE_ELAPSED", seconds: 545 });
  });

  it("corrects an existing elapsed observation in its own terms", () => {
    const [operation] = mustPlan(
      [edit({
        existing: {
          id: "event-fc",
          atSeconds: 532,
          captureSource: "ENTERED_AFTERWARD",
          occurredAt: null,
        },
      })],
      null,
    );
    expect(operation).toMatchObject({
      kind: "REPLACE_ELAPSED",
      correctEventId: "event-fc",
    });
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
      [edit({
        existing: {
          id: "event-fc",
          atSeconds: 532,
          captureSource: "CAPTURED_LIVE",
          occurredAt: "2026-08-30T10:08:52.000Z",
        },
      })],
      CHARGE_AT,
    );
    expect(operation).toMatchObject({ kind: "REPLACE", correctEventId: "event-fc" });
  });

});
