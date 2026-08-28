import { beforeEach, describe, expect, it } from "vitest";

import { api } from "../shared/api/client";
import { ApiRequestError } from "../shared/api/client";
import { queryRoast, resetDb, updateRoast } from "./db";

/**
 * The roast-event endpoints, end to end through MSW.
 *
 * What is worth proving here is the DERIVATION and the REFUSALS: the client
 * sends a wall-clock time and never an offset, and the transport must not
 * flatten "this roast has no charge" into the same answer as "this roast does
 * not exist".
 */
beforeEach(() => resetDb());

const ROAST = "roast-01";
const at = (seconds: number) =>
  new Date(Date.parse("2026-08-28T09:00:00.000Z") + seconds * 1000).toISOString();

const live = (milestone: Parameters<typeof api.recordRoastEvent>[1]["milestone"], seconds: number) =>
  api.recordRoastEvent(ROAST, {
    milestone,
    occurredAt: at(seconds),
    captureSource: "CAPTURED_LIVE",
  });

const observedEvents = async (roastId = ROAST) =>
  (await api.roastEvents(roastId)).filter(
    (event) => event.captureSource !== "LEGACY_UNVERIFIED",
  );

describe("recording milestones", () => {
  it("starts active capture with no observed events", async () => {
    expect(await observedEvents()).toEqual([]);
  });

  it("makes charge zero by definition, not by subtraction", async () => {
    const charge = await live("CHARGE", 0);
    expect(charge.atSeconds).toBe(0);
    expect(charge.milestone).toBe("CHARGE");
  });

  /**
   * THE SERVER OWNS `atSeconds`. The client posts `occurredAt` and nothing
   * else — two tabs cannot then disagree about what zero was.
   */
  it("derives the offset from the roast's own charge", async () => {
    await live("CHARGE", 0);
    const crack = await live("FIRST_CRACK_START", 511);
    expect(crack.atSeconds).toBe(511);
  });

  it("does not treat isolated pops as sustained first crack", async () => {
    await live("CHARGE", 0);
    await live("FIRST_ISOLATED_CRACK", 480);
    // The historical seed fallback remains unchanged until the sustained
    // milestone itself exists; isolated pops never become FC_START by naming.
    expect(queryRoast(ROAST)?.firstCrackSeconds).not.toBe(480);
    await live("FIRST_CRACK_START", 511);
    expect(queryRoast(ROAST)?.firstCrackSeconds).toBe(511);
  });

  it("keeps occurredAt and recordedAt apart", async () => {
    const charge = await live("CHARGE", 0);
    // Equal in spirit for a live mark, but they are different facts: one is
    // when it happened, the other when it was written. A retrospective entry
    // must not be able to masquerade as a live one.
    expect(charge.occurredAt).toBe(at(0));
    expect(charge.recordedAt).toEqual(expect.any(String));
    expect(charge.captureSource).toBe("CAPTURED_LIVE");
  });

  it("returns events in the order they happened", async () => {
    await live("CHARGE", 0);
    await live("DROP", 583);
    await api.recordRoastEvent(ROAST, {
      milestone: "DRY_END",
      occurredAt: at(306),
      captureSource: "ENTERED_AFTERWARD",
    });
    expect((await observedEvents()).map((e) => e.milestone)).toEqual([
      "CHARGE",
      "DRY_END",
      "DROP",
    ]);
  });

  it("carries no sensor reading unless one was given", async () => {
    // Nothing is inferred from elapsed time, and nothing is read off an image.
    expect((await live("CHARGE", 0)).observations).toEqual([]);
  });

  it("takes a reading against a named probe when there is one", async () => {
    await live("CHARGE", 0);
    const crack = await api.recordRoastEvent(ROAST, {
      milestone: "FIRST_CRACK_START",
      occurredAt: at(511),
      captureSource: "CAPTURED_LIVE",
      observations: [{ sensorId: "beadProbe", value: 196, unit: "CELSIUS" }],
    });
    expect(crack.observations).toEqual([
      { sensorId: "beadProbe", value: 196, unit: "CELSIUS" },
    ]);
  });
});

describe("refusals a caller has to tell apart", () => {
  it("refuses a second observation of one physical moment", async () => {
    await live("CHARGE", 0);
    await expect(live("CHARGE", 4)).rejects.toMatchObject({
      code: "INVALID_ACTION",
    });
  });

  it("retains a different-source observation of the same milestone", async () => {
    await live("CHARGE", 0);
    await live("DRY_END", 306);
    await api.recordRoastEvent(ROAST, {
      milestone: "DRY_END",
      occurredAt: at(302),
      captureSource: "ENTERED_AFTERWARD",
    });
    expect(
      (await api.roastEvents(ROAST)).filter(
        (event) => event.milestone === "DRY_END",
      ),
    ).toHaveLength(2);
  });

  it("refuses a milestone with no charge to measure from", async () => {
    await expect(live("DRY_END", 306)).rejects.toBeInstanceOf(ApiRequestError);
    await expect(live("DRY_END", 306)).rejects.toMatchObject({
      code: "INVALID_ACTION",
    });
  });

  it("allows an abort before charge, and leaves it no offset", async () => {
    // A wrong coffee is discovered at preheat. There is nothing to measure
    // from, and null says so rather than a fabricated zero.
    const abort = await api.recordRoastEvent(ROAST, {
      milestone: "ABORT",
      occurredAt: at(30),
      captureSource: "CAPTURED_LIVE",
      abortReason: "WRONG_COFFEE",
    });
    expect(abort.atSeconds).toBeNull();
    expect(abort.abortReason).toBe("WRONG_COFFEE");
    expect(queryRoast(ROAST)?.status).toBe("ABORTED");
    expect((await observedEvents()).some((event) => event.milestone === "DROP")).toBe(false);
  });

  it("makes DROP a normal completed roast and ABORT terminal without DROP", async () => {
    await live("CHARGE", 0);
    await live("DROP", 583);
    // A completed historical roast does not regress from CUPPED to RESTING.
    expect(queryRoast(ROAST)?.status).toBe("CUPPED");
    await expect(live("ABORT", 590)).rejects.toMatchObject({
      code: "INVALID_ACTION",
    });
  });

  it("404s a roast that does not exist", async () => {
    await expect(api.roastEvents("roast-nope")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("correcting a captured event", () => {
  it("re-derives the offset from the corrected time", async () => {
    await live("CHARGE", 0);
    const crack = await live("FIRST_CRACK_START", 511);
    const fixed = await api.correctRoastEvent(ROAST, crack.id, {
      occurredAt: at(496),
    });
    expect(fixed.atSeconds).toBe(496);
    expect(fixed.captureSource).toBe("ENTERED_AFTERWARD");
    expect(fixed.initialCaptureSource).toBe("CAPTURED_LIVE");
    expect(fixed.correctedAt).toEqual(expect.any(String));
  });

  it("reflows dependent offsets when charge is corrected", async () => {
    const charge = await live("CHARGE", 0);
    await live("FIRST_CRACK_START", 511);
    const fixedCharge = await api.correctRoastEvent(ROAST, charge.id, {
      occurredAt: at(10),
    });
    expect(fixedCharge.atSeconds).toBe(0);
    expect(
      (await observedEvents()).find(
        (event) => event.milestone === "FIRST_CRACK_START",
      )?.atSeconds,
    ).toBe(501);
  });

  it("leaves what it was not asked to change", async () => {
    await live("CHARGE", 0);
    const crack = await live("FIRST_CRACK_START", 511);
    const fixed = await api.correctRoastEvent(ROAST, crack.id, {
      note: "heard it late",
    });
    expect(fixed.occurredAt).toBe(crack.occurredAt);
    expect(fixed.note).toBe("heard it late");
  });

  it("404s an event that is not on this roast", async () => {
    await expect(
      api.correctRoastEvent(ROAST, "event-999", { note: "x" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("legacy GraphQL compatibility is a projection, not another authority", () => {
  it("lets the canonical sustained-FC and DROP events override old seed scalars", async () => {
    await live("CHARGE", 0);
    await live("FIRST_CRACK_START", 400);
    await live("DROP", 500);
    expect(queryRoast(ROAST)).toMatchObject({
      firstCrackSeconds: 400,
      dropSeconds: 500,
      developmentSeconds: 100,
      totalSeconds: 500,
    });
  });

  it("refuses an independently divergent scalar write", () => {
    expect(() =>
      updateRoast({ id: ROAST, firstCrackSeconds: 123 }),
    ).toThrow(/legacy projection of RoastEvents/i);
  });
});

describe("isolation between roasts", () => {
  it("keeps one roast's marks off another", async () => {
    await live("CHARGE", 0);
    expect(await observedEvents("roast-02")).toEqual([]);
  });
});
