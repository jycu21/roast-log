import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { authoredStartingProfiles } from "../src/entities/roast/batch-profile";
import { M10_CONFIG } from "../src/entities/roast/machine";
import { createRoastEventService } from "../src/entities/roast/roast-event";
import {
  resolvePlanOperation,
  type PlanningRepository,
} from "../src/features/roasts/lib/resolve-plan-operation";
import {
  ResolvePlanResponseSchema,
  type AcceptedRoastPlanSnapshot,
  type RoastDetailRest,
} from "../src/shared/api/contracts";
import { FilesystemArtifactStore } from "./empirical/artifact-store";
import { createEmpiricalRestHandler } from "./empirical/rest";
import { createEmpiricalService } from "./empirical/service";
import { SqliteEmpiricalRepository } from "./empirical/sqlite-repository";
import { createCoreRoastRestHandler } from "./core/rest";
import { SqliteCoreRoastRepository } from "./core/sqlite-roast-repository";
import { createRoastEventRestHandler } from "./roast-events/rest";
import { SqliteRoastEventRepository } from "./roast-events/sqlite-repository";

/**
 * The whole loop, end to end, against one SQLite file and one artifact
 * directory:
 *
 *   choose the coffee and the machine profile → resolve a plan → accept it →
 *   define an experiment around it → log the roast → CHARGE → mark what
 *   happened → DROP → reopen it → defer a tasting on purpose → upload the real
 *   curve screenshot → read the artifact back → taste it → compare it with
 *   another roast → conclude the experiment → RESTART → reopen
 *
 * Not every roast does all of this, and that is the point of the loop being
 * made of separate deliberate acts. This one does, because the question the
 * test exists to answer is whether all of it is still true after the process
 * has gone away.
 */

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const lot = {
  id: "lot-kiambu",
  name: "Kenya Kiambu AA",
  process: "Washed",
  densityGramsPerLitre: 705,
  moisturePct: 10.7,
};
const profile = authoredStartingProfiles(M10_CONFIG)[0]!;
const machine = { ...M10_CONFIG, id: "machine-m10", active: true };

const planningRepository: PlanningRepository = {
  profileById: (id) => (id === profile.id ? profile : null),
  machineForProfile: (candidate) => (candidate.id === profile.id ? machine : null),
  lotById: (id) => (id === lot.id ? lot : null),
  lots: () => [lot],
  roasts: () => [],
};

const acceptedPlan = (): AcceptedRoastPlanSnapshot => {
  const resolution = ResolvePlanResponseSchema.parse(
    resolvePlanOperation({
      request: {
        machineBatchProfileId: profile.id,
        greenLotId: lot.id,
        cupGoal: "OMNI",
      },
      repository: planningRepository,
    }),
  );
  if (resolution.status !== "RESOLVED") throw new Error("Fixture did not resolve.");
  return {
    resolution,
    display: {
      chargeBias: resolution.decision.finalChargeBias ?? "STANDARD",
      cupGoal: "OMNI",
      chargeTempC: { low: "198", high: "202" },
      drying: { low: "255", high: "275" },
      maillard: { low: "190", high: "215" },
      development: { low: "65", high: "80" },
      deltaBtC: { low: "7", high: "10" },
      referenceRoastId: null,
    },
    acceptedAt: "2026-08-28T09:55:00.000Z",
  };
};

type Handle = (request: Request) => Promise<Response>;

const call = async (
  handle: Handle,
  method: string,
  path: string,
  body?: unknown,
) => {
  const response = await handle(
    new Request(`http://local.test${path}`, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
    }),
  );
  return { response, body: (await response.json()) as never };
};

const bytesOf = (text: string) => new TextEncoder().encode(text);

describe("the whole roasting loop", () => {
  it("is still true after the service restarts", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-loop-e2e-"));
    directories.push(directory);
    const databasePath = join(directory, "roast-log.sqlite");
    const artifactRoot = join(directory, "artifacts");

    const openAll = () => {
      const core = new SqliteCoreRoastRepository(databasePath);
      const events = new SqliteRoastEventRepository(databasePath);
      const empirical = new SqliteEmpiricalRepository(databasePath);
      let sequence = 0;
      const service = createEmpiricalService(empirical, {
        id: (prefix) => `${prefix}-${++sequence}-${Math.random().toString(16).slice(2, 8)}`,
      });
      const store = new FilesystemArtifactStore(artifactRoot);
      return {
        core,
        events,
        empirical,
        service,
        roasts: createCoreRoastRestHandler(core) as Handle,
        timeline: createRoastEventRestHandler(
          createRoastEventService(events, { now: () => "2026-08-28T12:00:00.000Z" }),
        ) as Handle,
        review: createEmpiricalRestHandler(service, empirical, store) as Handle,
        close: () => {
          empirical.close();
          events.close();
          core.close();
        },
      };
    };

    let app = openAll();
    app.core.putLot({ ...lot, origin: "Kenya", remainingGrams: 5000 });
    app.core.putMachine(machine);

    const logRoast = async (roastDate: string) => {
      const created = await call(app.roasts, "POST", "/api/roasts", {
        greenLotId: lot.id,
        newLotName: null,
        roasterId: machine.id,
        machineBatchProfileId: profile.id,
        roastDate,
        greenInGrams: 1000,
        curvePhotoUrl: null,
        plan: acceptedPlan(),
      });
      expect(created.response.status).toBe(201);
      const id = (created.body as { roast: RoastDetailRest }).roast.id;
      // NOTHING ELSE. Creating a roast writes its empirical row in the same
      // transaction, so every roast can enter the review workflow immediately
      // — no second call, and no test-only setup standing in for one.
      return id;
    };

    // An earlier roast of the same lot — the thing the experiment is against.
    const baselineId = await logRoast("2026-08-21");
    const roastId = await logRoast("2026-08-28");

    // The plan was accepted first; the experiment is described around it and
    // cannot change it.
    const experiment = await call(app.review, "POST", "/api/experiments", {
      hypothesis: "A gentler charge will keep more acidity.",
      baselineRoastId: baselineId,
      intendedChange: "Charge 8 degrees lower.",
      roastId,
      conclusionTask: {},
    });
    expect(experiment.response.status).toBe(200);
    const experimentId = (experiment.body as { id: string }).id;
    // Describing a test did not re-resolve or edit the accepted plan.
    expect(
      ((await call(app.roasts, "GET", `/api/roasts/${roastId}`))
        .body as RoastDetailRest).savedPlan,
    ).toEqual(acceptedPlan());

    // CHARGE, what happened, DROP.
    for (const [milestone, occurredAt] of [
      ["CHARGE", "2026-08-28T10:00:00.000Z"],
      ["DRY_END", "2026-08-28T10:04:15.000Z"],
      ["FIRST_CRACK_START", "2026-08-28T10:08:30.000Z"],
      ["DROP", "2026-08-28T10:09:50.000Z"],
    ] as const)
      expect(
        (
          await call(app.timeline, "POST", `/api/roasts/${roastId}/events`, {
            milestone,
            occurredAt,
            captureSource: "CAPTURED_LIVE",
          })
        ).response.status,
      ).toBe(200);
    await call(app.roasts, "PATCH", `/api/roasts/${roastId}`, {
      roastedOutGrams: 850,
      firstCrackTempC: 196,
      dropTempC: 204,
    });

    // Reaching DROP created nothing on the worklist. Everything below is asked
    // for, one act at a time.
    expect(app.empirical.workItemsForRoast(roastId).map((item) => item.kind)).toEqual(
      ["CONCLUDE_EXPERIMENT"],
    );

    // Deferred on purpose, with the roaster's own date.
    const tasteTask = await call(app.review, "POST", "/api/work-items", {
      kind: "TASTE_ROAST",
      roastId,
      actionableAt: "2026-09-01T09:00:00.000Z",
      note: "Taste once it has rested.",
    });
    const compareTask = await call(app.review, "POST", "/api/work-items", {
      kind: "CONTROLLED_COMPARISON",
      roastId,
    });

    // The curve screenshot, with real bytes.
    const image = bytesOf("PNG-curve-batch-02");
    const uploaded = await app.review(
      new Request(
        `http://local.test/api/roasts/${roastId}/attachments?kind=CURVE_SCREENSHOT`,
        {
          method: "POST",
          headers: {
            "content-type": "image/png",
            "x-artifact-filename": encodeURIComponent("batch-02-curve.png"),
          },
          body: image as unknown as BodyInit,
        },
      ),
    );
    expect(uploaded.status).toBe(200);
    const attachmentId = ((await uploaded.json()) as { id: string }).id;

    // Tasted, against the task that asked for it.
    const tasted = await call(app.review, "POST", `/api/roasts/${roastId}/taste`, {
      taskId: (tasteTask.body as { id: string }).id,
      descriptive: {
        structuredOutcomes: ["SWEET_AND_CLEAR"],
        flavourDescriptors: ["Blackcurrant"],
        acidity: 8,
        sweetness: 8,
        bitterness: 1,
        body: 6,
        clarity: 8,
        roastiness: 1,
        aftertaste: 8,
        notes: "Clean and sweet.",
      },
      preference: {
        preference: "LIKED",
        targetFit: "GOOD_FIT",
        worksForBlack: true,
        worksForMilk: false,
        approvedForRepeat: true,
        preferredReference: false,
        notes: null,
      },
    });
    expect(tasted.response.status).toBe(200);

    // Compared with the baseline, completing the task that asked for it.
    const comparison = await call(app.review, "POST", "/api/comparisons", {
      roastAId: roastId,
      roastBId: baselineId,
      evaluationMethod: "CUPPING",
      blindVsKnown: "BLIND",
      evaluatedAt: "2026-09-02T10:00:00.000Z",
      result: "PREFERRED_A",
      note: "More acidity, as expected.",
      taskId: (compareTask.body as { id: string }).id,
    });
    expect(comparison.response.status).toBe(200);

    // And the finding, recorded against the task the experiment created.
    const conclusionTask = app.empirical
      .workItemsForRoast(roastId)
      .find((item) => item.kind === "CONCLUDE_EXPERIMENT")!;
    await call(app.review, "POST", `/api/experiments/${experimentId}/conclusion`, {
      taskId: conclusionTask.id,
      conclusion: "SUPPORTS",
      conclusionNote: "Clearly brighter on the table.",
    });

    /* -- restart ---------------------------------------------------------- */
    app.close();
    app = openAll();

    const detail = (await call(app.roasts, "GET", `/api/roasts/${roastId}`))
      .body as RoastDetailRest;
    expect(detail).toMatchObject({
      status: "RESTING",
      greenLot: { id: lot.id },
      roaster: { id: machine.id },
      machineBatchProfileId: profile.id,
      timing: { firstCrackSeconds: 510, dropSeconds: 590 },
      metrics: { developmentSeconds: 80, totalSeconds: 590, weightLossPct: 15 },
      sourceClassification: "REAL_ARTIFACT",
    });
    // The plan is the one that was accepted, never re-resolved.
    expect(detail.savedPlan?.acceptedAt).toBe("2026-08-28T09:55:00.000Z");

    const review = (await call(app.review, "GET", `/api/roasts/${roastId}/review`))
      .body as never as {
      outcome: { descriptive: { notes: string } | null; preference: unknown };
      experiment: { status: string; conclusion: string; hypothesis: string };
      comparisons: { roastBId: string; result: string }[];
      attachments: { fileName: string; contentUrl: string | null }[];
      workItems: { kind: string; status: string; actionableAt: string | null }[];
    };
    expect(review.experiment).toMatchObject({
      status: "CONCLUDED",
      conclusion: "SUPPORTS",
      hypothesis: "A gentler charge will keep more acidity.",
    });
    expect(review.comparisons).toEqual([
      expect.objectContaining({ roastBId: baselineId, result: "PREFERRED_A" }),
    ]);
    expect(review.outcome.descriptive?.notes).toBe("Clean and sweet.");
    expect(review.attachments).toEqual([
      expect.objectContaining({ fileName: "batch-02-curve.png" }),
    ]);
    expect(
      review.workItems.map((item) => [item.kind, item.status]).sort(),
    ).toEqual(
      [
        ["CONCLUDE_EXPERIMENT", "COMPLETED"],
        ["CONTROLLED_COMPARISON", "COMPLETED"],
        ["TASTE_ROAST", "COMPLETED"],
      ].sort(),
    );

    // The artifact is still the artifact.
    const content = await app.review(
      new Request(`http://local.test/api/attachments/${attachmentId}/content`),
    );
    expect(content.status).toBe(200);
    expect([...new Uint8Array(await content.arrayBuffer())]).toEqual([...image]);

    // Events kept their own provenance through all of it.
    const timeline = (await call(app.timeline, "GET", `/api/roasts/${roastId}/events`))
      .body as never as { milestone: string; captureSource: string }[];
    expect(timeline.map((event) => event.milestone)).toEqual([
      "CHARGE",
      "DRY_END",
      "FIRST_CRACK_START",
      "DROP",
    ]);
    expect(new Set(timeline.map((event) => event.captureSource))).toEqual(
      new Set(["CAPTURED_LIVE"]),
    );
    app.close();
  });
});
