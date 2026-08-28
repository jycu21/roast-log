import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { technicalEligibilityFor } from "../../src/entities/roast/evidence-eligibility";
import type {
  DeferredWorkItem,
  RoastColourMeasurement,
} from "../../src/entities/roast/empirical-outcome";
import type { SourceClassification } from "../../src/entities/roast/source-classification";
import {
  emptyTechnicalAssessment,
  type TechnicalRoastAssessment,
} from "../../src/entities/roast/technical-assessment";
import type {
  DescriptiveSensoryResult,
  SensoryPreferenceAssessment,
} from "../../src/entities/roast/sensory-outcome";
import { profileStore, resetDb } from "../../src/test/db";
import { createEmpiricalService } from "./service";
import { SqliteEmpiricalRepository } from "./sqlite-repository";

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const technical = (): TechnicalRoastAssessment => ({
  ...emptyTechnicalAssessment(),
  assessmentState: "COMPLETE",
  mechanicalValidity: {
    state: "RECONSTRUCTABLE",
    reachedDrop: true,
    corrections: "RECORDED",
    missingRequiredEvents: [],
    reasons: [],
  },
  roastExecutionValidity: { state: "NO_CONCERN_RECORDED", reasons: [] },
  observedDefects: [
    { type: "SCORCHING", observed: false, note: "Explicitly assessed." },
  ],
  measuredOutcomes: {
    weightLossPct: 14.7,
    phaseEvents: [],
  },
  assessedAt: "2026-08-29T11:00:00.000Z",
});

const descriptive: DescriptiveSensoryResult = {
  structuredOutcomes: ["SWEET_AND_CLEAR"],
  flavourDescriptors: ["Bergamot", "Honey"],
  sweetness: 8,
  acidity: 7.5,
  bitterness: 1,
  body: 6,
  clarity: 8.5,
  roastiness: 1,
  aftertaste: 8,
  notes: "Bright, sweet and clean.",
};

const preference: SensoryPreferenceAssessment = {
  preference: "LIKED",
  targetFit: "PARTIAL_FIT",
  worksForBlack: true,
  worksForMilk: false,
  approvedForRepeat: true,
  preferredReference: false,
  notes: "Good black coffee; too light for milk.",
};

const open = (path: string) => {
  const repository = new SqliteEmpiricalRepository(path);
  let idSequence = 0;
  let timeSequence = 0;
  const service = createEmpiricalService(repository, {
    id: (prefix) => `${prefix}-${++idSequence}`,
    now: () =>
      new Date(Date.parse("2026-08-29T09:00:00.000Z") + timeSequence++ * 1000)
        .toISOString(),
  });
  return { repository, service };
};

describe("durable empirical outcome layer", () => {
  it("survives restart without collapsing technical, sensory, or preference", () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-empirical-"));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, "roast-log.sqlite");
    let runtime = open(databasePath);
    runtime.repository.ensureRoast("roast-real", "MANUALLY_ATTESTED_REAL");
    runtime.repository.ensureRoast("roast-baseline", "REAL_ARTIFACT");

    runtime.service.setExecution("roast-real", "STALLED");
    runtime.service.setCorrections("roast-real", [
      { kind: "DROP_TIMING_CHANGE", deltaSeconds: -8 },
      {
        kind: "CHANNEL_SETPOINT_CHANGE",
        stepId: "s8",
        channelId: "heater",
        actualValue: 72,
      },
    ]);
    runtime.service.saveOutcome("roast-real", {
      axis: "TECHNICAL",
      value: technical(),
    });

    const colourTask = runtime.service.createWorkItem({
      kind: "MEASURE_ROAST_COLOUR",
      roastId: "roast-real",
      actionableAt: "2026-08-30T09:00:00.000Z",
    });
    runtime.service.recordColour(colourTask.id, {
      roastId: "roast-real",
      value: 68.4,
      scale: "Agtron Gourmet",
      device: "Lighttells CM-100",
      sampleForm: "GROUND",
      measuredAt: "2026-08-30T09:30:00.000Z",
      sourceClassification: "MANUALLY_ATTESTED_REAL",
    });

    const tasteTask = runtime.service.createWorkItem({
      kind: "TASTE_ROAST",
      roastId: "roast-real",
      actionableAt: "2026-08-31T09:00:00.000Z",
    });
    runtime.service.saveTaste(
      "roast-real",
      { descriptive, preference },
      tasteTask.id,
    );

    const attachmentTask = runtime.service.createWorkItem({
      kind: "ATTACH_CURVE_SCREENSHOT",
      roastId: "roast-real",
    });
    const attachment = runtime.service.attach(
      {
        roastId: "roast-real",
        kind: "CURVE_SCREENSHOT",
        fileName: "batch-15-curve.png",
        mediaType: "image/png",
        byteSize: 482_103,
        contentHash: "sha256:47a3",
        createdAt: "2026-08-29T09:20:00.000Z",
        importedAt: "2026-08-29T09:21:00.000Z",
        sourceClassification: "REAL_ARTIFACT",
        storageKey: "47/a3/47a3000000000000000000000000000000000000000000000000000000000000",
      },
      attachmentTask.id,
    );

    const pendingExperiment = runtime.service.createExperiment({
      hypothesis: "Reducing late heat will improve clarity.",
      baselineRoastId: "roast-baseline",
      intendedChange: "Reduce heater one step at sustained first crack.",
      roastId: "roast-real",
      sourceClassification: "MANUALLY_ATTESTED_REAL",
    });
    const concludedExperiment = runtime.service.createExperiment({
      hypothesis: "A shorter development will reduce roastiness.",
      baselineRoastId: "roast-baseline",
      intendedChange: "Drop 10 seconds earlier.",
      roastId: "roast-real",
      sourceClassification: "MANUALLY_ATTESTED_REAL",
    });
    const concludeTask = runtime.service.createWorkItem({
      kind: "CONCLUDE_EXPERIMENT",
      experimentId: concludedExperiment.id,
      roastId: "roast-real",
    });
    runtime.service.concludeExperiment(
      concludedExperiment.id,
      "INCONCLUSIVE",
      "Difference was below confident detection.",
      concludeTask.id,
    );

    const reviewTask = runtime.service.createWorkItem({
      kind: "REVIEW_HISTORICAL_SOURCE_STATUS",
      lotId: "lot-legacy",
      actionableAt: "2026-09-15T00:00:00.000Z",
    });

    runtime.repository.close();
    runtime = open(databasePath);

    const roast = runtime.repository.roast("roast-real")!;
    expect(roast).toMatchObject({
      sourceClassification: "MANUALLY_ATTESTED_REAL",
      execution: "STALLED",
      corrections: [
        { kind: "DROP_TIMING_CHANGE", deltaSeconds: -8 },
        { kind: "CHANNEL_SETPOINT_CHANGE", actualValue: 72 },
      ],
      technical: technical(),
      descriptive,
      preference,
    });
    expect(roast).not.toHaveProperty("score");
    expect(roast).not.toHaveProperty("total");

    expect(runtime.repository.coloursForRoast("roast-real")).toEqual([
      expect.objectContaining({
        value: 68.4,
        scale: "Agtron Gourmet",
        device: "Lighttells CM-100",
        sampleForm: "GROUND",
        measuredAt: "2026-08-30T09:30:00.000Z",
        sourceClassification: "MANUALLY_ATTESTED_REAL",
      }),
    ]);

    const restoredAttachment = runtime.repository.attachmentsForRoast("roast-real")[0]!;
    expect(restoredAttachment).toEqual(attachment);
    for (const fabricated of ["curve", "ror", "timeSeries", "events", "temperatures"])
      expect(restoredAttachment).not.toHaveProperty(fabricated);

    expect(runtime.repository.experiment(pendingExperiment.id)).toMatchObject({
      status: "PENDING_CONCLUSION",
      conclusion: null,
      concludedAt: null,
    });
    expect(runtime.repository.experiment(concludedExperiment.id)).toMatchObject({
      status: "CONCLUDED",
      conclusion: "INCONCLUSIVE",
      conclusionNote: "Difference was below confident detection.",
    });

    expect(runtime.repository.workItem(reviewTask.id)).toMatchObject({
      status: "PENDING",
      createdAt: reviewTask.createdAt,
      actionableAt: "2026-09-15T00:00:00.000Z",
      lotId: "lot-legacy",
    });
    for (const completedId of [
      colourTask.id,
      tasteTask.id,
      attachmentTask.id,
      concludeTask.id,
    ])
      expect(runtime.repository.workItem(completedId)).toMatchObject({
        status: "COMPLETED",
        completedAt: expect.any(String),
      });
    runtime.repository.close();
  });

  it("keeps task completion atomic with colour and outcome creation", () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-atomic-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("roast-atomic", "REAL_ARTIFACT");

    const task = runtime.service.createWorkItem({
      kind: "MEASURE_ROAST_COLOUR",
      roastId: "roast-atomic",
    });
    const invalidColour: RoastColourMeasurement = {
      id: "colour-invalid",
      roastId: "roast-missing",
      value: 70,
      scale: "Custom verified scale",
      device: null,
      sampleForm: "WHOLE_BEAN",
      measuredAt: "2026-08-29T10:00:00.000Z",
      sourceClassification: "REAL_ARTIFACT",
    };
    expect(() =>
      runtime.repository.insertColourAndCompleteWorkItem(
        invalidColour,
        { ...task, status: "COMPLETED", completedAt: "2026-08-29T10:00:00.000Z" },
      ),
    ).toThrow();
    expect(runtime.repository.workItem(task.id)?.status).toBe("PENDING");
    expect(runtime.repository.coloursForRoast("roast-atomic")).toEqual([]);

    const tasteTask = runtime.service.createWorkItem({
      kind: "TASTE_ROAST",
      roastId: "roast-atomic",
    });
    const changed = {
      ...runtime.repository.roast("roast-atomic")!,
      descriptive,
      preference,
    };
    expect(() =>
      runtime.repository.saveOutcomeAndCompleteWorkItem(changed, {
        ...tasteTask,
        id: "work-missing",
        status: "COMPLETED",
        completedAt: "2026-08-29T10:00:00.000Z",
      }),
    ).toThrow();
    expect(runtime.repository.roast("roast-atomic")).toMatchObject({
      descriptive: null,
      preference: null,
    });
    expect(runtime.repository.workItem(tasteTask.id)?.status).toBe("PENDING");
    runtime.repository.close();
  });

  it("rolls back experiment state when its conclusion task cannot complete", () => {
    const directory = mkdtempSync(join(tmpdir(), "experiment-atomic-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("baseline", "REAL_ARTIFACT");
    runtime.repository.ensureRoast("experiment-roast", "REAL_ARTIFACT");
    runtime.service.saveOutcome("experiment-roast", {
      axis: "PREFERENCE",
      value: {
        ...preference,
        approvedForRepeat: false,
        preferredReference: false,
      },
    });
    const experiment = runtime.service.createExperiment({
      hypothesis: "One deliberate change will improve clarity.",
      baselineRoastId: "baseline",
      intendedChange: "Reduce late heat.",
      roastId: "experiment-roast",
      sourceClassification: "REAL_ARTIFACT",
    });
    const missingTask: DeferredWorkItem = {
      id: "work-missing",
      kind: "CONCLUDE_EXPERIMENT",
      status: "COMPLETED",
      createdAt: "2026-08-29T09:00:00.000Z",
      actionableAt: null,
      completedAt: "2026-08-29T10:00:00.000Z",
      roastId: null,
      lotId: null,
      experimentId: experiment.id,
      note: null,
    };
    expect(() =>
      runtime.repository.concludeExperiment(
        {
          ...experiment,
          status: "CONCLUDED",
          conclusion: "SUPPORTS",
          concludedAt: "2026-08-29T10:00:00.000Z",
        },
        missingTask,
      ),
    ).toThrow();
    expect(runtime.repository.experiment(experiment.id)).toMatchObject({
      status: "PENDING_CONCLUSION",
      conclusion: null,
    });
    runtime.repository.close();
  });

  it("does not auto-calibrate when an experiment is concluded", () => {
    resetDb();
    const before = structuredClone(profileStore.byId("Kaleido M10:800"));
    const directory = mkdtempSync(join(tmpdir(), "experiment-calibration-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("baseline", "REAL_ARTIFACT");
    const experiment = runtime.service.createExperiment({
      hypothesis: "Earlier drop reduces roastiness.",
      baselineRoastId: "baseline",
      intendedChange: "Drop 10 seconds earlier.",
      roastId: null,
      sourceClassification: "REAL_ARTIFACT",
    });
    const task = runtime.service.createWorkItem({
      kind: "CONCLUDE_EXPERIMENT",
      experimentId: experiment.id,
    });
    runtime.service.concludeExperiment(experiment.id, "SUPPORTS", null, task.id);

    expect(profileStore.byId("Kaleido M10:800")).toEqual(before);
    expect(runtime.repository.experiment(experiment.id)?.conclusion).toBe("SUPPORTS");
    expect(runtime.repository.roast("baseline")?.preference).toBeNull();
    expect(runtime.repository.roast("experiment-roast")).toBeNull();
    runtime.repository.close();
  });

  it.each<SourceClassification>([
    "DEMO_FIXTURE",
    "GENERATED_EXAMPLE",
    "UNVERIFIED_HISTORICAL",
  ])("persists %s and keeps it ineligible for calibration", (classification) => {
    const directory = mkdtempSync(join(tmpdir(), "source-classification-"));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, "roast-log.sqlite");
    let runtime = open(databasePath);
    runtime.repository.ensureRoast("roast-source", classification);
    // Bootstrapping the same roast elsewhere must not silently reclassify it.
    runtime.repository.ensureRoast("roast-source", "REAL_ARTIFACT");
    runtime.service.saveOutcome("roast-source", {
      axis: "TECHNICAL",
      value: technical(),
    });
    runtime.repository.close();

    runtime = open(databasePath);
    const restored = runtime.repository.roast("roast-source")!;
    expect(restored.sourceClassification).toBe(classification);
    expect(
      technicalEligibilityFor(
        "MACHINE_CALIBRATION",
        restored.technical,
        restored.sourceClassification,
      ),
    ).toMatchObject({ status: "EXCLUDED" });
    runtime.repository.close();
  });
});
