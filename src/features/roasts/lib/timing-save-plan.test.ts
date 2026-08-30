import { describe, expect, it } from "vitest";

import {
  planTimingSave,
  refusedTimings,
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

  /**
   * The telling happens at the CONTROL, not after the save. These assertions
   * pin which edits are flagged there; the wording itself lives beside the
   * field and is covered by the form's own tests.
   */
  it("flags nothing when nothing was refused", () => {
    expect(refusedTimings(planTimingSave([edit()], CHARGE_AT))).toEqual([]);
    expect(refusedTimings(planTimingSave([edit({ changed: false })], null))).toEqual([]);
    expect(refusedTimings(planTimingSave([edit({ desired: null })], null))).toEqual([]);
  });

  it("flags exactly the fields whose values cannot be anchored", () => {
    expect(
      refusedTimings(planTimingSave([edit(), drop], null)).map((o) => o.edit.key),
    ).toEqual(["firstCrackSeconds", "dropSeconds"]);
    expect(
      refusedTimings(planTimingSave([edit({ changed: false }), drop], null))
        .map((o) => o.edit.key),
    ).toEqual(["dropSeconds"]);
  });
});
