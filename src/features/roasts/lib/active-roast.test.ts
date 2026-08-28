import { describe, expect, it } from "vitest";
import {
  advanceGuideForMilestone,
  elapsedSeconds,
  guideTargetFor,
  initialGuideIndex,
  milestoneAvailable,
  moveGuide,
  runSheetMode,
} from "./active-roast";
import { authoredStartingProfiles } from "../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../entities/roast/machine";
import { CUP_GOAL_OFFSETS } from "../../../entities/roast/cup-goal";
import { GENERIC_V1 } from "../../../entities/roast/generic-v1";
import { resolvePlan as resolveMachinePlan } from "../../../entities/roast/resolve-plan";
import type { RoastEvent, RoastMilestone } from "../../../shared/api/contracts";

const PROFILE = authoredStartingProfiles(M10_CONFIG).find(
  (p) => p.nominalBatchSizeG === 600,
)!;

const SEQUENCE = resolveMachinePlan({
  machine: M10_CONFIG,
  profile: PROFILE,
  chargeBias: "STANDARD",
  earlyEnergyBias: "STANDARD",
  cupGoal: CUP_GOAL_OFFSETS.OMNI,
  heuristic: GENERIC_V1,
}).resolvedSequence;

const CHARGE_AT = "2026-08-28T09:00:00.000Z";

const event = (
  milestone: RoastMilestone,
  atSeconds: number | null,
  occurredAt = CHARGE_AT,
): RoastEvent => ({
  id: `e-${milestone}`,
  roastId: "roast-1",
  milestone,
  atSeconds,
  occurredAt,
  recordedAt: occurredAt,
  captureSource: "CAPTURED_LIVE",
  initialCaptureSource: "CAPTURED_LIVE",
  correctedAt: null,
  observations: [],
  abortReason: null,
  note: null,
});

const charged = [event("CHARGE", 0)];

describe("which sheet is showing", () => {
  it("is a document until someone starts a roast", () => {
    expect(runSheetMode([], false)).toBe("DOCUMENT");
  });

  it("is ready once started, before there is a charge", () => {
    expect(runSheetMode([], true)).toBe("READY");
  });

  it("is active from the charge event, not from the UI flag", () => {
    // The flag is gone after a refresh; the event is not. That asymmetry is
    // the whole reason the clock hangs off the event.
    expect(runSheetMode(charged, false)).toBe("ACTIVE");
  });

  it("is finished at drop, and at abort", () => {
    expect(runSheetMode([...charged, event("DROP", 580)], true)).toBe("FINISHED");
    expect(runSheetMode([event("ABORT", null)], true)).toBe("FINISHED");
  });

  it("treats abort as terminal even with a charge in front of it", () => {
    expect(runSheetMode([...charged, event("ABORT", 120)], true)).toBe("FINISHED");
  });
});

describe("the clock", () => {
  const now = Date.parse(CHARGE_AT) + 384_000;

  it("reads nothing before charge — not zero", () => {
    // `0:00` before a charge would claim a roast that has not started.
    expect(elapsedSeconds([], now)).toBeNull();
  });

  it("counts from the persisted charge event", () => {
    expect(elapsedSeconds(charged, now)).toBe(384);
  });

  it("survives a remount, because it is not a component timer", () => {
    const first = elapsedSeconds(charged, now);
    const second = elapsedSeconds([...charged], now);
    expect(second).toBe(first);
  });

  it("never runs backwards on a clock skew", () => {
    expect(elapsedSeconds(charged, Date.parse(CHARGE_AT) - 5_000)).toBe(0);
  });
});

describe("which milestones can be pressed", () => {
  it("offers charge and abort before anything has happened", () => {
    expect(milestoneAvailable([], "CHARGE")).toBe(true);
    expect(milestoneAvailable([], "ABORT")).toBe(true);
  });

  it("withholds everything measured from charge until there is one", () => {
    for (const milestone of [
      "DRY_END",
      "FIRST_ISOLATED_CRACK",
      "FIRST_CRACK_START",
      "DROP",
    ] as const)
      expect(milestoneAvailable([], milestone)).toBe(false);
  });

  it("opens them once charged", () => {
    expect(milestoneAvailable(charged, "FIRST_CRACK_START")).toBe(true);
  });

  /**
   * Double activation. One physical moment gets one observation — a second
   * press is a duplicate, not a correction, and correcting is a later act on
   * the edit path.
   */
  it("goes inert once its observation exists", () => {
    const withCrack = [...charged, event("FIRST_CRACK_START", 500)];
    expect(milestoneAvailable(withCrack, "FIRST_CRACK_START")).toBe(false);
    expect(milestoneAvailable(charged, "CHARGE")).toBe(false);
  });

  it("closes everything once the roast is finished", () => {
    const dropped = [...charged, event("DROP", 580)];
    expect(milestoneAvailable(dropped, "FIRST_CRACK_START")).toBe(false);
  });
});

/**
 * THE BOUNDARY THIS MODULE EXISTS FOR.
 *
 * The cursor is where the operator has scrolled the instructions to. It is not
 * a claim about the coffee, it is never persisted, and nothing downstream may
 * read it as evidence that a physical transition happened.
 */
describe("the guide cursor", () => {
  it("maps a milestone to the step that waits on it", () => {
    const target = guideTargetFor(SEQUENCE, "FIRST_CRACK_START");
    expect(target).not.toBeNull();
    expect(SEQUENCE[target!]?.trigger).toMatchObject({
      kind: "ROAST_EVENT",
      event: "FIRST_CRACK_START",
    });
  });

  it("maps charge to the clock's zero, which no roast event names", () => {
    const target = guideTargetFor(SEQUENCE, "CHARGE");
    expect(SEQUENCE[target!]?.trigger).toMatchObject({ kind: "TIME" });
  });

  it("maps the isolated crack to nothing at all", () => {
    // There is no authored step for the early pops. It is an observation the
    // sheet does not schedule, so it must not drag the guide anywhere.
    expect(guideTargetFor(SEQUENCE, "FIRST_ISOLATED_CRACK")).toBeNull();
    expect(guideTargetFor(SEQUENCE, "ABORT")).toBeNull();
  });

  it("moves the cursor forward for a milestone", () => {
    const fc = guideTargetFor(SEQUENCE, "FIRST_CRACK_START")!;
    expect(advanceGuideForMilestone(SEQUENCE, "FIRST_CRACK_START", 0)).toBe(fc);
  });

  it("NEVER moves it backwards", () => {
    // An operator who has read ahead is not corrected by the roast catching up.
    const dryEnd = guideTargetFor(SEQUENCE, "DRY_END")!;
    expect(advanceGuideForMilestone(SEQUENCE, "DRY_END", dryEnd + 4)).toBe(
      dryEnd + 4,
    );
  });

  it("leaves the cursor alone for a milestone with no step", () => {
    expect(advanceGuideForMilestone(SEQUENCE, "FIRST_ISOLATED_CRACK", 7)).toBe(7);
  });

  it("re-derives on mount by the same forward-only rule", () => {
    const fc = guideTargetFor(SEQUENCE, "FIRST_CRACK_START")!;
    const events = [
      event("CHARGE", 0),
      event("DRY_END", 320),
      event("FIRST_CRACK_START", 500),
    ];
    expect(initialGuideIndex(SEQUENCE, events)).toBe(fc);
  });

  it("starts at the top when nothing has been marked", () => {
    expect(initialGuideIndex(SEQUENCE, [])).toBe(0);
  });

  it("steps by hand within the sequence, and no further", () => {
    expect(moveGuide(0, -1, 17)).toBe(0);
    expect(moveGuide(16, 1, 17)).toBe(16);
    expect(moveGuide(3, 1, 17)).toBe(4);
  });

  it("does not fabricate an observation for a step it skipped past", () => {
    // Jumping the cursor to first crack says nothing about dry end. The only
    // record of dry end is a dry-end EVENT, and there isn't one.
    const events = [event("CHARGE", 0), event("FIRST_CRACK_START", 500)];
    const index = initialGuideIndex(SEQUENCE, events);
    expect(index).toBe(guideTargetFor(SEQUENCE, "FIRST_CRACK_START"));
    expect(events.some((e) => e.milestone === "DRY_END")).toBe(false);
  });
});
