import { beforeEach, describe, expect, it } from "vitest";

import { api } from "../shared/api/client";
import { empiricalStore, resetDb } from "./db";

/**
 * The empirical review endpoints, end to end through MSW.
 *
 * The domain service and its SQLite adapter already existed and were tested;
 * what did not exist was any way to reach them from a browser. These prove the
 * transport carries the three axes as SIBLINGS and never blends them.
 */
beforeEach(() => resetDb());

const ROAST = "roast-01";

/** A real file with real bytes — the transport now carries the artifact itself. */
const curveFile = (name = "roast-15.png", body = "PNG-BYTES-15") =>
  new File([body], name, { type: "image/png" });

describe("reading a roast's review", () => {
  it("carries the three axes separately, with no combined score", async () => {
    const review = await api.review(ROAST);
    expect(review.outcome).toMatchObject({
      roastId: ROAST,
      technical: null,
      descriptive: null,
      preference: null,
    });
    // There is deliberately no total, rank, grade or quality anywhere.
    const keys = Object.keys(review.outcome);
    for (const forbidden of ["score", "total", "rank", "quality", "grade"])
      expect(keys).not.toContain(forbidden);
  });

  it("says how much the record can be trusted", async () => {
    // Seeded roasts are demo fixtures, and the transport says so rather than
    // letting them pass as real evidence.
    expect((await api.review(ROAST)).outcome.sourceClassification).toBe(
      "DEMO_FIXTURE",
    );
  });

  it("starts with no colour and no attachment", async () => {
    const review = await api.review(ROAST);
    expect(review.colours).toEqual([]);
    expect(review.attachments).toEqual([]);
  });

  it("404s a roast that does not exist", async () => {
    await expect(api.review("roast-nope")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("deferred work", () => {
  it("carries actionableAt from the server, never a client guess", async () => {
    const items = await api.workItems();
    const taste = items.find((item) => item.kind === "TASTE_ROAST");
    expect(taste?.actionableAt).toEqual(expect.any(String));

    // Null means "whenever", not "now" — and the two must stay distinct.
    const attach = items.find(
      (item) => item.kind === "ATTACH_CURVE_SCREENSHOT",
    );
    expect(attach?.actionableAt).toBeNull();
  });

  it("completes the task the work was done for", async () => {
    const items = await api.workItems();
    const task = items.find((item) => item.kind === "ATTACH_CURVE_SCREENSHOT")!;

    await api.attach(task.roastId!, curveFile(), {
      taskId: task.id,
      kind: "CURVE_SCREENSHOT",
    });

    const after = await api.workItems();
    expect(after.find((item) => item.id === task.id)?.status).toBe("COMPLETED");
  });
});

describe("an attachment is a reference, not a data source", () => {
  it("stores metadata and nothing derived from the image", async () => {
    const task = (await api.workItems()).find(
      (item) => item.kind === "ATTACH_CURVE_SCREENSHOT",
    )!;
    const attachment = await api.attach(task.roastId!, curveFile(), {
      taskId: task.id,
      kind: "CURVE_SCREENSHOT",
    });

    // Nothing parsed, sampled, OCRed or reconstructed. If any of these ever
    // appear, something has started reading the picture.
    const keys = Object.keys(attachment);
    for (const forbidden of [
      "samples",
      "series",
      "rateOfRise",
      "ror",
      "curve",
      "detectedEvents",
      "temperatures",
    ])
      expect(keys).not.toContain(forbidden);
    expect(attachment.fileName).toBe("roast-15.png");
  });
});

describe("roast colour", () => {
  it("records a value against a named scale", async () => {
    const task = empiricalStore.service.createWorkItem({
      kind: "MEASURE_ROAST_COLOUR",
      roastId: ROAST,
    });
    const colour = await api.recordColour(ROAST, {
      taskId: task.id,
      value: 62,
      // No manufacturer is assumed anywhere in this path.
      scale: "Agtron gourmet",
      sampleForm: "GROUND",
      measuredAt: "2026-08-30T10:00:00.000Z",
    });
    expect(colour).toMatchObject({ value: 62, scale: "Agtron gourmet" });

    const review = await api.review(ROAST);
    expect(review.colours).toHaveLength(1);
  });

  it("refuses a colour with no scale", async () => {
    const task = empiricalStore.service.createWorkItem({
      kind: "MEASURE_ROAST_COLOUR",
      roastId: ROAST,
    });
    await expect(
      api.recordColour(ROAST, {
        taskId: task.id,
        value: 62,
        scale: "   ",
        sampleForm: "GROUND",
        measuredAt: "2026-08-30T10:00:00.000Z",
      }),
    ).rejects.toMatchObject({ code: "INVALID_ACTION" });
  });
});

describe("tasting", () => {
  it("saves description and preference without merging them", async () => {
    const task = empiricalStore.service.createWorkItem({
      kind: "TASTE_ROAST",
      roastId: ROAST,
    });
    const outcome = await api.saveTaste(ROAST, {
      taskId: task.id,
      descriptive: {
        structuredOutcomes: ["SWEET_AND_CLEAR"],
        flavourDescriptors: ["red apple"],
        acidity: 7,
        sweetness: 7,
        bitterness: 3,
        body: 5,
        clarity: 8,
        roastiness: 2,
        aftertaste: 6,
        notes: null,
      },
      preference: {
        preference: "LIKED",
        targetFit: "GOOD_FIT",
        worksForBlack: true,
        worksForMilk: null,
        approvedForRepeat: true,
        preferredReference: null,
        notes: null,
      },
    });

    // Liking it is recorded beside what it tasted of — never folded into it.
    expect(outcome.descriptive?.clarity).toBe(8);
    expect(outcome.preference?.preference).toBe("LIKED");
    expect(outcome.technical).toBeNull();
  });
});

describe("concluding an experiment", () => {
  const seedExperiment = () => {
    const experiment = empiricalStore.service.createExperiment({
      hypothesis: "Shorter Maillard may restore fruit intensity.",
      baselineRoastId: "roast-02",
      intendedChange: "Maillard target −15 s.",
      roastId: ROAST,
      sourceClassification: "REAL_ARTIFACT",
    });
    const task = empiricalStore.service.createWorkItem({
      kind: "CONCLUDE_EXPERIMENT",
      experimentId: experiment.id,
    });
    return { experiment, task };
  };

  it("records the conclusion and completes the task", async () => {
    const { experiment, task } = seedExperiment();
    const concluded = await api.concludeExperiment(experiment.id, {
      taskId: task.id,
      conclusion: "SUPPORTS",
    });
    expect(concluded).toMatchObject({
      status: "CONCLUDED",
      conclusion: "SUPPORTS",
    });
  });

  /**
   * A conclusion is a finding, not a rule change. Nothing about the profile,
   * the plan or any future roast may move because a hypothesis was supported.
   */
  it("changes no profile and no plan", async () => {
    const { experiment, task } = seedExperiment();
    const profileBefore = structuredClone(
      await api.profile("Kaleido M10:600"),
    );

    await api.concludeExperiment(experiment.id, {
      taskId: task.id,
      conclusion: "SUPPORTS",
    });

    expect(await api.profile("Kaleido M10:600")).toEqual(profileBefore);
  });

  it("refuses a second conclusion", async () => {
    const { experiment, task } = seedExperiment();
    await api.concludeExperiment(experiment.id, {
      taskId: task.id,
      conclusion: "INCONCLUSIVE",
    });
    await expect(
      api.concludeExperiment(experiment.id, {
        taskId: task.id,
        conclusion: "SUPPORTS",
      }),
    ).rejects.toMatchObject({ code: "INVALID_ACTION" });
  });
});

/**
 * The dev-server gap.
 *
 * `seedEmpirical()` was wired only into `resetDb()`, which every test calls in
 * `beforeEach` — so the suite was green while the running app served an empty
 * store: every `/review` answered 404 ("Could not load this roast's record")
 * and the list's source badge fell back to UNVERIFIED_HISTORICAL for records
 * that are demo fixtures.
 *
 * These assert the two surfaces AGREE, which is what actually broke. A list row
 * claiming one classification while its detail 404s is the shape of the bug.
 */
describe("the list and the review agree about every roast", () => {
  it("gives every listed roast a review that resolves", async () => {
    const list = await api.roasts({});
    expect(list.rows.length).toBeGreaterThan(5);

    for (const row of list.rows) {
      const review = await api.review(row.id);
      expect(review.outcome.roastId).toBe(row.id);
    }
  });

  it("classifies a roast the same way in both places", async () => {
    const list = await api.roasts({});
    for (const row of list.rows) {
      const review = await api.review(row.id);
      expect(row.sourceClassification).toBe(
        review.outcome.sourceClassification,
      );
      // And the seeded demo data says what it is rather than falling back.
      expect(row.sourceClassification).toBe("DEMO_FIXTURE");
    }
  });
});
