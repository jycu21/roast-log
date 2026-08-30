import { describe, expect, it } from "vitest";
import { OUTCOMES, ADVISOR_RULES } from "../../../entities/roast/outcome";
import {
  advisorCard,
  previousAcceptedRoast,
  type RoastOrderFields,
} from "./advisor";

describe("advisor card", () => {
  it("shows nothing until a cupping has recorded an outcome", () => {
    expect(advisorCard({ primaryOutcome: null, stalled: false })).toBeNull();
    expect(
      advisorCard({ primaryOutcome: undefined, stalled: false }),
    ).toBeNull();
  });

  it("looks the rule up from the primary outcome", () => {
    const card = advisorCard({ primaryOutcome: "ASHY", stalled: false });
    expect(card).toMatchObject({
      ruleId: "R-07",
      header: "Next roast — one change",
      text: "Drop 3°C earlier — the finish is picking up scorch, not roast.",
      tag: "Rule R-07",
      footer: "R-07 · Rules-based, not a prediction",
    });
  });

  it("covers all eleven outcomes with a distinct rule id", () => {
    const ids = OUTCOMES.map((outcome) => ADVISOR_RULES[outcome].id);
    expect(ids).toHaveLength(11);
    expect(new Set(ids).size).toBe(11);
    for (const outcome of OUTCOMES) {
      expect(advisorCard({ primaryOutcome: outcome, stalled: false })).not.toBe(
        null,
      );
    }
  });

  it("replaces the suggestion entirely when the roast stalled", () => {
    const card = advisorCard({ primaryOutcome: "ASHY", stalled: true });
    expect(card).toMatchObject({
      ruleId: "R-M1",
      header: "Next roast — fix the mechanics",
      tag: "Mechanical",
      tagToneClass: "text-flag",
      footer: "R-M1 · Rules-based, not a prediction",
    });
    // The taste rule must not leak through.
    expect(card?.text).not.toContain("scorch");
  });

  it("offers actions only while pending", () => {
    expect(advisorCard({ primaryOutcome: "FLAT", stalled: false })).toMatchObject(
      { state: "PENDING", pending: true, stateLabel: null },
    );
    expect(
      advisorCard({ primaryOutcome: "FLAT", stalled: false, state: "ACCEPTED" }),
    ).toMatchObject({
      pending: false,
      stateLabel: "Accepted · carried into the next roast of this lot",
      stateToneClass: "text-brown",
    });
    expect(
      advisorCard({
        primaryOutcome: "FLAT",
        stalled: false,
        state: "DISMISSED",
      }),
    ).toMatchObject({ pending: false, stateLabel: "Dismissed" });
  });
});

describe("previous accepted roast", () => {
  // Brazil Fazenda Rainha: batch 03 was accepted, so cupping batch 07 asks
  // Better / Same / Worse. Straight from the design's seeded state.
  const roasts: RoastOrderFields[] = [
    {
      id: "r3",
      batch: "03",
      roastDate: "2026-07-24",
      greenLotId: "brazil",
      advisorState: "ACCEPTED",
    },
    {
      id: "r7",
      batch: "07",
      roastDate: "2026-07-28",
      greenLotId: "brazil",
      advisorState: null,
    },
    {
      id: "r8",
      batch: "08",
      roastDate: "2026-07-28",
      greenLotId: "colombia",
      advisorState: "ACCEPTED",
    },
  ];

  it("finds the accepted suggestion on the previous roast of the same lot", () => {
    const previous = previousAcceptedRoast(roasts[1]!, roasts);
    expect(previous?.batch).toBe("03");
  });

  it("does not reach across lots", () => {
    const colombiaLater: RoastOrderFields = {
      id: "r13",
      batch: "13",
      roastDate: "2026-08-01",
      greenLotId: "colombia",
    };
    expect(previousAcceptedRoast(colombiaLater, roasts)?.batch).toBe("08");
    // Brazil's batch 03 is accepted but belongs to another lot.
    expect(
      previousAcceptedRoast(
        { id: "x", batch: "20", roastDate: "2026-08-02", greenLotId: "kenya" },
        roasts,
      ),
    ).toBeNull();
  });

  it("returns null when the previous roast was dismissed rather than accepted", () => {
    const dismissed = roasts.map((r) =>
      r.batch === "03" ? { ...r, advisorState: "DISMISSED" as const } : r,
    );
    expect(previousAcceptedRoast(dismissed[1]!, dismissed)).toBeNull();
  });

  it("only considers the most recent earlier roast, not any earlier one", () => {
    const withLaterDismissal: RoastOrderFields[] = [
      ...roasts,
      {
        id: "r5",
        batch: "05",
        roastDate: "2026-07-26",
        greenLotId: "brazil",
        advisorState: "DISMISSED",
      },
    ];
    // 05 sits between 03 and 07 and was dismissed, so 07 asks nothing.
    expect(previousAcceptedRoast(roasts[1]!, withLaterDismissal)).toBeNull();
  });

  it("ignores the roast itself and anything later", () => {
    expect(previousAcceptedRoast(roasts[0]!, roasts)).toBeNull();
  });
});
