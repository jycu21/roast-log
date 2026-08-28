import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { restDaysBetween } from "../../src/entities/roast/roast-comparison";
import { technicalEligibilityFor } from "../../src/entities/roast/evidence-eligibility";
import type { SourceClassification } from "../../src/entities/roast/source-classification";
import { profileStore, resetDb } from "../../src/test/db";
import {
  ArtifactStoreError,
  FilesystemArtifactStore,
  sha256Hex,
  storageKeyFor,
  type ArtifactStore,
} from "./artifact-store";
import { createEmpiricalRestHandler } from "./rest";
import { createEmpiricalService } from "./service";
import { SqliteEmpiricalRepository } from "./sqlite-repository";

/**
 * The empirical loop, proved against REAL SQLite and a REAL directory.
 *
 * Everything here goes through the REST boundary the browser talks to, and
 * everything durable is re-read after the process is torn down and reopened —
 * because "it was in memory and the response looked right" is exactly the
 * claim that has always turned out to be wrong later.
 */

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const workspace = (label: string) => {
  const directory = mkdtempSync(join(tmpdir(), `${label}-`));
  temporaryDirectories.push(directory);
  return {
    databasePath: join(directory, "roast-log.sqlite"),
    artifactRoot: join(directory, "artifacts"),
  };
};

const open = (
  databasePath: string,
  artifactRoot: string,
  overrides: { store?: ArtifactStore } = {},
) => {
  const repository = new SqliteEmpiricalRepository(databasePath);
  let idSequence = 0;
  let timeSequence = 0;
  const service = createEmpiricalService(repository, {
    id: (prefix) => `${prefix}-${++idSequence}`,
    now: () =>
      new Date(Date.parse("2026-08-29T09:00:00.000Z") + timeSequence++ * 60_000)
        .toISOString(),
  });
  const store = overrides.store ?? new FilesystemArtifactStore(artifactRoot);
  return {
    repository,
    service,
    store,
    handle: createEmpiricalRestHandler(service, repository, store),
  };
};

const call = async (
  handle: (request: Request) => Promise<Response>,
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

const upload = async (
  handle: (request: Request) => Promise<Response>,
  roastId: string,
  fileName: string,
  bytes: Uint8Array,
  extra: { taskId?: string; mediaType?: string } = {},
) => {
  const params = new URLSearchParams({ kind: "CURVE_SCREENSHOT" });
  if (extra.taskId) params.set("taskId", extra.taskId);
  const response = await handle(
    new Request(
      `http://local.test/api/roasts/${roastId}/attachments?${params.toString()}`,
      {
        method: "POST",
        headers: {
          "content-type": extra.mediaType ?? "image/png",
          "x-artifact-filename": encodeURIComponent(fileName),
        },
        body: bytes as unknown as BodyInit,
      },
    ),
  );
  return { response, body: (await response.json()) as never };
};

const bytesOf = (text: string) => new TextEncoder().encode(text);

/**
 * Byte-for-byte comparison as plain numbers.
 *
 * A typed array built here and one built by the fetch implementation come from
 * different realms, so `toEqual` reports "no visual difference" on two arrays
 * that hold identical bytes. Comparing the contents asks the question that was
 * actually meant.
 */
const sameBytes = (actual: ArrayBuffer, expected: Uint8Array) =>
  expect([...new Uint8Array(actual)]).toEqual([...expected]);

const filesUnder = (root: string): string[] => {
  if (!existsSync(root)) return [];
  const found: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) walk(path);
      else found.push(path);
    }
  };
  walk(root);
  return found;
};

const seedRoasts = (
  runtime: ReturnType<typeof open>,
  ids: string[],
  source: SourceClassification = "REAL_ARTIFACT",
) => {
  for (const id of ids) runtime.repository.ensureRoast(id, source);
};

describe("the empirical loop survives a restart", () => {
  it("keeps the experiment, its task, the attestation, the comparison and the artifact", async () => {
    const { databasePath, artifactRoot } = workspace("empirical-loop");
    let runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a", "roast-b"]);
    runtime.repository.ensureRoast("roast-old", "UNVERIFIED_HISTORICAL");

    const experiment = await call(runtime.handle, "POST", "/api/experiments", {
      hypothesis: "A gentler charge will keep more acidity.",
      baselineRoastId: "roast-b",
      intendedChange: "Charge 8 degrees lower.",
      roastId: "roast-a",
      conclusionTask: { actionableAt: "2026-09-05T09:00:00.000Z" },
    });
    expect(experiment.response.status).toBe(200);
    expect(experiment.body).toMatchObject({
      status: "PENDING_CONCLUSION",
      conclusion: null,
      concludedAt: null,
    });

    const deferred = await call(runtime.handle, "POST", "/api/work-items", {
      kind: "MEASURE_ROAST_COLOUR",
      roastId: "roast-a",
      actionableAt: "2026-09-01T09:00:00.000Z",
      note: "Colour meter is at the other site until Tuesday.",
    });
    expect(deferred.body).toMatchObject({ status: "PENDING" });

    const attested = await call(runtime.handle, "POST", "/api/roasts/roast-old/source", {
      classification: "MANUALLY_ATTESTED_REAL",
      note: "Found the roaster's notebook page for this batch.",
    });
    expect(attested.body).toMatchObject({
      outcome: { sourceClassification: "MANUALLY_ATTESTED_REAL" },
      attestation: {
        previousClassification: "UNVERIFIED_HISTORICAL",
        newClassification: "MANUALLY_ATTESTED_REAL",
        changedAt: expect.any(String),
      },
    });

    const comparison = await call(runtime.handle, "POST", "/api/comparisons", {
      roastAId: "roast-a",
      roastBId: "roast-b",
      evaluationMethod: "CUPPING",
      blindVsKnown: "BLIND",
      evaluatedAt: "2026-09-04T10:00:00.000Z",
      result: "PREFERRED_A",
      note: "A was cleaner through the finish.",
    });
    expect(comparison.response.status).toBe(200);

    const image = bytesOf("PNG roast-a-curve");
    const attachment = await upload(runtime.handle, "roast-a", "curve.png", image);
    expect(attachment.body).toMatchObject({
      fileName: "curve.png",
      mediaType: "image/png",
      byteSize: image.byteLength,
      contentHash: sha256Hex(image),
      contentUrl: expect.stringContaining("/content"),
    });

    const conclusionTask = runtime.repository
      .workItems()
      .find((item) => item.kind === "CONCLUDE_EXPERIMENT")!;
    const concluded = await call(
      runtime.handle,
      "POST",
      `/api/experiments/${(experiment.body as { id: string }).id}/conclusion`,
      {
        taskId: conclusionTask.id,
        conclusion: "SUPPORTS",
        conclusionNote: "Clear on the table.",
      },
    );
    expect(concluded.body).toMatchObject({ status: "CONCLUDED", conclusion: "SUPPORTS" });

    runtime.repository.close();
    runtime = open(databasePath, artifactRoot);

    const review = await call(runtime.handle, "GET", "/api/roasts/roast-a/review");
    expect(review.body).toMatchObject({
      outcome: { roastId: "roast-a", sourceClassification: "REAL_ARTIFACT" },
      experiment: { status: "CONCLUDED", conclusion: "SUPPORTS" },
      comparisons: [
        {
          roastAId: "roast-a",
          roastBId: "roast-b",
          result: "PREFERRED_A",
          blindVsKnown: "BLIND",
        },
      ],
      attachments: [{ fileName: "curve.png", byteSize: image.byteLength }],
    });

    // The deferred colour task is still outstanding, with the date the roaster
    // gave it and no date anybody invented.
    const items = runtime.repository.workItems();
    expect(items.find((item) => item.kind === "MEASURE_ROAST_COLOUR")).toMatchObject({
      status: "PENDING",
      actionableAt: "2026-09-01T09:00:00.000Z",
    });
    expect(items.find((item) => item.kind === "CONCLUDE_EXPERIMENT")).toMatchObject({
      status: "COMPLETED",
    });

    expect(runtime.repository.attestationsForRoast("roast-old")).toEqual([
      expect.objectContaining({
        previousClassification: "UNVERIFIED_HISTORICAL",
        newClassification: "MANUALLY_ATTESTED_REAL",
      }),
    ]);
    expect(runtime.repository.roast("roast-old")?.sourceClassification).toBe(
      "MANUALLY_ATTESTED_REAL",
    );

    // The bytes come back byte for byte from a process that never wrote them.
    const attachmentId = (attachment.body as { id: string }).id;
    const fetched = await runtime.handle(
      new Request(`http://local.test/api/attachments/${attachmentId}/content`),
    );
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get("content-type")).toBe("image/png");
    sameBytes(await fetched.arrayBuffer(), image);
    runtime.repository.close();
  });

  it("keeps a pending experiment pending across a restart", async () => {
    const { databasePath, artifactRoot } = workspace("empirical-pending");
    let runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a", "roast-b"]);
    const created = await call(runtime.handle, "POST", "/api/experiments", {
      hypothesis: "Later dry end will add body.",
      baselineRoastId: "roast-b",
      intendedChange: "Hold the air one step lower.",
      roastId: "roast-a",
    });

    runtime.repository.close();
    runtime = open(databasePath, artifactRoot);

    expect(runtime.repository.experiment((created.body as { id: string }).id)).toMatchObject({
      status: "PENDING_CONCLUSION",
      conclusion: null,
      concludedAt: null,
    });
    // Asking for no conclusion task means no task exists. Nothing invents one.
    expect(runtime.repository.workItems()).toEqual([]);
    runtime.repository.close();
  });
});

describe("a comparison references roasts and owns no measured fact", () => {
  it("stores ids, method, blinding, time and a human result, and nothing else", async () => {
    const { databasePath, artifactRoot } = workspace("comparison-shape");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a", "roast-b"]);
    const { body } = await call(runtime.handle, "POST", "/api/comparisons", {
      roastAId: "roast-a",
      roastBId: "roast-b",
      evaluationMethod: "BREWED",
      blindVsKnown: "KNOWN",
      evaluatedAt: "2026-09-04T10:00:00.000Z",
      result: "NO_DIFFERENCE",
    });

    expect(Object.keys(body as object).sort()).toEqual([
      "blindVsKnown",
      "createdAt",
      "evaluatedAt",
      "evaluationMethod",
      "id",
      "note",
      "result",
      "roastAId",
      "roastBId",
    ]);
    // Not one measured value is copied in. They belong to the roasts.
    for (const forbidden of [
      "firstCrackSeconds",
      "dropSeconds",
      "dtrPct",
      "weightLossPct",
      "colour",
      "developmentSeconds",
      "sweetness",
      "score",
      "total",
      "winner",
      "restDays",
    ])
      expect(body as object).not.toHaveProperty(forbidden);
    runtime.repository.close();
  });

  it("refuses a comparison against a roast that does not exist, or against itself", async () => {
    const { databasePath, artifactRoot } = workspace("comparison-refusal");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const missing = await call(runtime.handle, "POST", "/api/comparisons", {
      roastAId: "roast-a",
      roastBId: "roast-nope",
      evaluationMethod: "CUPPING",
      blindVsKnown: "BLIND",
      evaluatedAt: "2026-09-04T10:00:00.000Z",
      result: "INCONCLUSIVE",
    });
    expect(missing.response.status).toBe(404);
    expect(runtime.repository.comparisonsForRoast("roast-a")).toEqual([]);

    const itself = await call(runtime.handle, "POST", "/api/comparisons", {
      roastAId: "roast-a",
      roastBId: "roast-a",
      evaluationMethod: "CUPPING",
      blindVsKnown: "BLIND",
      evaluatedAt: "2026-09-04T10:00:00.000Z",
      result: "INCONCLUSIVE",
    });
    expect(itself.response.status).toBe(422);
    runtime.repository.close();
  });

  it("derives rest age from the dates rather than storing it", () => {
    expect(restDaysBetween("2026-08-28", "2026-09-04T10:00:00.000Z")).toBe(7);
    // Correcting either date moves the answer, which is the point of not
    // keeping a third copy of it.
    expect(restDaysBetween("2026-08-30", "2026-09-04T10:00:00.000Z")).toBe(5);
    expect(restDaysBetween("2026-09-10", "2026-09-04T10:00:00.000Z")).toBeNull();
    expect(restDaysBetween("not a date", "2026-09-04T10:00:00.000Z")).toBeNull();
  });

  it("completes the linked task in the same write, or completes nothing", async () => {
    const { databasePath, artifactRoot } = workspace("comparison-task");
    let runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a", "roast-b"]);
    const task = runtime.service.createWorkItem({
      kind: "CONTROLLED_COMPARISON",
      roastId: "roast-a",
    });

    // A refused comparison must leave the task exactly as it was, or a roaster
    // loses the reminder and has no comparison to show for it.
    const refused = await call(runtime.handle, "POST", "/api/comparisons", {
      roastAId: "roast-a",
      roastBId: "roast-missing",
      evaluationMethod: "CUPPING",
      blindVsKnown: "BLIND",
      evaluatedAt: "2026-09-04T10:00:00.000Z",
      result: "PREFERRED_A",
      taskId: task.id,
    });
    expect(refused.response.status).toBe(404);
    expect(runtime.repository.workItem(task.id)?.status).toBe("PENDING");

    const saved = await call(runtime.handle, "POST", "/api/comparisons", {
      roastAId: "roast-a",
      roastBId: "roast-b",
      evaluationMethod: "CUPPING",
      blindVsKnown: "BLIND",
      evaluatedAt: "2026-09-04T10:00:00.000Z",
      result: "PREFERRED_A",
      taskId: task.id,
    });
    expect(saved.response.status).toBe(200);

    runtime.repository.close();
    runtime = open(databasePath, artifactRoot);
    expect(runtime.repository.workItem(task.id)).toMatchObject({
      status: "COMPLETED",
      completedAt: expect.any(String),
    });
    expect(runtime.repository.comparisonsForRoast("roast-a")).toHaveLength(1);
    runtime.repository.close();
  });

  it("promotes no reference and calibrates nothing when a comparison is saved", async () => {
    resetDb();
    const before = structuredClone(profileStore.byId("Kaleido M10:800"));
    const { databasePath, artifactRoot } = workspace("comparison-consequence");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a", "roast-b"]);
    await call(runtime.handle, "POST", "/api/comparisons", {
      roastAId: "roast-a",
      roastBId: "roast-b",
      evaluationMethod: "CUPPING",
      blindVsKnown: "BLIND",
      evaluatedAt: "2026-09-04T10:00:00.000Z",
      result: "PREFERRED_A",
    });

    expect(profileStore.byId("Kaleido M10:800")).toEqual(before);
    // Preferring A in the cup changes nothing about either record.
    expect(runtime.repository.roast("roast-a")?.preference).toBeNull();
    expect(runtime.repository.roast("roast-b")?.preference).toBeNull();
    runtime.repository.close();
  });
});

describe("source attestation is deliberate, audited and narrow", () => {
  it("records the change and leaves unrelated saves alone", async () => {
    const { databasePath, artifactRoot } = workspace("attestation-audit");
    let runtime = open(databasePath, artifactRoot);
    runtime.repository.ensureRoast("roast-old", "UNVERIFIED_HISTORICAL");

    // An ordinary edit, recording execution, must not reclassify anything.
    await call(runtime.handle, "PATCH", "/api/roasts/roast-old/review/execution", {
      execution: "STALLED",
    });
    expect(runtime.repository.roast("roast-old")?.sourceClassification).toBe(
      "UNVERIFIED_HISTORICAL",
    );
    // Nor does attaching an artifact.
    await upload(runtime.handle, "roast-old", "scan.png", bytesOf("PNG-scan"));
    expect(runtime.repository.roast("roast-old")?.sourceClassification).toBe(
      "UNVERIFIED_HISTORICAL",
    );
    expect(runtime.repository.attestationsForRoast("roast-old")).toEqual([]);

    await call(runtime.handle, "POST", "/api/roasts/roast-old/source", {
      classification: "MANUALLY_ATTESTED_REAL",
      note: "Confirmed against the notebook.",
    });

    runtime.repository.close();
    runtime = open(databasePath, artifactRoot);
    expect(runtime.repository.attestationsForRoast("roast-old")).toEqual([
      {
        id: expect.any(String),
        roastId: "roast-old",
        previousClassification: "UNVERIFIED_HISTORICAL",
        newClassification: "MANUALLY_ATTESTED_REAL",
        changedAt: expect.any(String),
        note: "Confirmed against the notebook.",
      },
    ]);
    // And the classification survived the unrelated execution edit above.
    expect(runtime.repository.roast("roast-old")).toMatchObject({
      sourceClassification: "MANUALLY_ATTESTED_REAL",
      execution: "STALLED",
    });
    runtime.repository.close();
  });

  it("keeps demo, generated and unverified records out of calibration", async () => {
    const { databasePath, artifactRoot } = workspace("attestation-eligibility");
    const runtime = open(databasePath, artifactRoot);
    const cases: SourceClassification[] = [
      "DEMO_FIXTURE",
      "GENERATED_EXAMPLE",
      "UNVERIFIED_HISTORICAL",
    ];
    for (const classification of cases) {
      runtime.repository.ensureRoast(`roast-${classification}`, classification);
      expect(
        technicalEligibilityFor("MACHINE_CALIBRATION", null, classification).status,
      ).toBe("EXCLUDED");
    }
    // Reviewing one by hand is the only thing that changes that.
    await call(runtime.handle, "POST", "/api/roasts/roast-DEMO_FIXTURE/source", {
      classification: "MANUALLY_ATTESTED_REAL",
    });
    expect(
      technicalEligibilityFor("MACHINE_CALIBRATION", null, "MANUALLY_ATTESTED_REAL").status,
    ).not.toBe("EXCLUDED");
    runtime.repository.close();
  });
});

describe("artifact bytes", () => {
  it("does not overwrite an earlier file when two uploads share a name", async () => {
    const { databasePath, artifactRoot } = workspace("artifact-names");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const first = bytesOf("FIRST-CURVE");
    const second = bytesOf("SECOND-CURVE-DIFFERENT");

    const a = await upload(runtime.handle, "roast-a", "Screenshot.png", first);
    const b = await upload(runtime.handle, "roast-a", "Screenshot.png", second);
    expect((a.body as { id: string }).id).not.toBe((b.body as { id: string }).id);

    for (const [attachment, bytes] of [
      [a, first],
      [b, second],
    ] as const) {
      const response = await runtime.handle(
        new Request(
          `http://local.test/api/attachments/${(attachment.body as { id: string }).id}/content`,
        ),
      );
      sameBytes(await response.arrayBuffer(), bytes);
    }
    runtime.repository.close();
  });

  it("cannot be talked out of the artifact root", async () => {
    const { artifactRoot } = workspace("artifact-traversal");
    const store = new FilesystemArtifactStore(artifactRoot);
    for (const key of [
      "../../etc/passwd",
      "/etc/passwd",
      "aa/bb/../../../../etc/passwd",
      "..%2F..%2Fetc%2Fpasswd",
      "aa/bb/not-a-hash",
      "",
    ])
      await expect(store.read(key)).rejects.toBeInstanceOf(ArtifactStoreError);

    // A filename that looks like an attack is stored as a LABEL, and the bytes
    // land under a hash like everything else.
    const second = workspace("artifact-label");
    const runtime = open(second.databasePath, second.artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const bytes = bytesOf("nice try");
    const { body } = await upload(runtime.handle, "roast-a", "../../../etc/passwd", bytes);
    expect(body as object).toMatchObject({ fileName: "../../../etc/passwd" });
    expect(filesUnder(second.artifactRoot)).toEqual([
      join(second.artifactRoot, storageKeyFor(sha256Hex(bytes))),
    ]);
    runtime.repository.close();
  });

  it("leaves no metadata behind when the bytes cannot be stored", async () => {
    const { databasePath, artifactRoot } = workspace("artifact-file-failure");
    const broken: ArtifactStore = {
      put: () => Promise.reject(new Error("disk is full")),
      read: () => Promise.reject(new Error("nothing stored")),
      remove: () => Promise.resolve(),
    };
    const runtime = open(databasePath, artifactRoot, { store: broken });
    seedRoasts(runtime, ["roast-a"]);

    await expect(
      upload(runtime.handle, "roast-a", "curve.png", bytesOf("PNG")),
    ).rejects.toThrow(/disk is full/);
    // No row that looks like a stored artifact and resolves to nothing.
    expect(runtime.repository.attachmentsForRoast("roast-a")).toEqual([]);
    runtime.repository.close();
  });

  it("leaves no permanent untracked file when the row cannot be written", async () => {
    const { databasePath, artifactRoot } = workspace("artifact-db-failure");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const bytes = bytesOf("PNG-orphan");

    // This task belongs to a lot rather than to this roast, so the metadata
    // insert refuses after the bytes have already been written.
    const strayTask = runtime.service.createWorkItem({
      kind: "ATTACH_CURVE_SCREENSHOT",
      lotId: "lot-1",
    });
    const refused = await upload(runtime.handle, "roast-a", "curve.png", bytes, {
      taskId: strayTask.id,
    });
    expect(refused.response.status).toBe(422);
    expect(runtime.repository.attachmentsForRoast("roast-a")).toEqual([]);
    expect(filesUnder(artifactRoot)).toEqual([]);
    runtime.repository.close();
  });

  it("keeps bytes belonging to an earlier attachment when a later insert fails", async () => {
    const { databasePath, artifactRoot } = workspace("artifact-shared-bytes");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const bytes = bytesOf("PNG-shared");
    const kept = await upload(runtime.handle, "roast-a", "curve.png", bytes);

    const strayTask = runtime.service.createWorkItem({
      kind: "ATTACH_CURVE_SCREENSHOT",
      lotId: "lot-1",
    });
    await upload(runtime.handle, "roast-a", "curve-again.png", bytes, {
      taskId: strayTask.id,
    });

    // The rollback must not delete an artifact another row points at.
    const response = await runtime.handle(
      new Request(
        `http://local.test/api/attachments/${(kept.body as { id: string }).id}/content`,
      ),
    );
    sameBytes(await response.arrayBuffer(), bytes);
    runtime.repository.close();
  });

  it("stores a screenshot without deriving anything from the picture", async () => {
    const { databasePath, artifactRoot } = workspace("artifact-semantics");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const { body } = await upload(
      runtime.handle,
      "roast-a",
      "curve.png",
      bytesOf("PNG-curve"),
    );

    // Storage changed. Meaning did not: no curve, no samples, no rate of rise,
    // no detected first crack, no temperatures read off the image.
    for (const forbidden of [
      "samples",
      "series",
      "curve",
      "ror",
      "rateOfRise",
      "firstCrackSeconds",
      "temperatures",
      "points",
      "ocr",
      "extracted",
    ])
      expect(body as object).not.toHaveProperty(forbidden);
    expect(runtime.repository.roast("roast-a")).toMatchObject({
      technical: null,
      execution: null,
    });
    runtime.repository.close();
  });

  it("never puts the storage key on the wire", async () => {
    const { databasePath, artifactRoot } = workspace("artifact-locator");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const { body } = await upload(runtime.handle, "roast-a", "curve.png", bytesOf("PNG-x"));
    const attachmentId = (body as { id: string }).id;

    expect(body as object).not.toHaveProperty("storageKey");
    expect(JSON.stringify(body)).not.toContain(artifactRoot);
    expect((body as { contentUrl: string }).contentUrl).toBe(
      `/api/attachments/${attachmentId}/content`,
    );
    // The row still knows where the bytes are; the wire simply does not.
    expect(runtime.repository.attachment(attachmentId)?.storageKey).toMatch(
      /^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{64}$/,
    );
    runtime.repository.close();
  });

  it("says so plainly when a historical row has metadata and no file", async () => {
    const { databasePath, artifactRoot } = workspace("artifact-historical");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a"]);
    const historical = runtime.service.attach({
      roastId: "roast-a",
      kind: "CURVE_SCREENSHOT",
      fileName: "imported-2019.png",
      mediaType: "image/png",
      byteSize: 1024,
      contentHash: null,
      createdAt: "2019-05-04T09:00:00.000Z",
      importedAt: "2026-08-29T09:00:00.000Z",
      sourceClassification: "UNVERIFIED_HISTORICAL",
      storageKey: null,
    });

    const review = await call(runtime.handle, "GET", "/api/roasts/roast-a/review");
    expect(
      (review.body as { attachments: { contentUrl: string | null }[] }).attachments,
    ).toEqual([expect.objectContaining({ contentUrl: null })]);
    const response = await runtime.handle(
      new Request(`http://local.test/api/attachments/${historical.id}/content`),
    );
    expect(response.status).toBe(404);
    runtime.repository.close();
  });
});

describe("an experiment changes nothing on its own", () => {
  it("touches no profile, no plan rule and no roast approval", async () => {
    resetDb();
    const before = structuredClone(profileStore.byId("Kaleido M10:800"));
    const { databasePath, artifactRoot } = workspace("experiment-inertness");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a", "roast-b"]);

    const created = await call(runtime.handle, "POST", "/api/experiments", {
      hypothesis: "A cooler charge keeps acidity.",
      baselineRoastId: "roast-b",
      intendedChange: "Charge 8 degrees lower.",
      roastId: "roast-a",
    });
    await call(
      runtime.handle,
      "POST",
      `/api/experiments/${(created.body as { id: string }).id}/conclusion`,
      { conclusion: "SUPPORTS" },
    );

    expect(profileStore.byId("Kaleido M10:800")).toEqual(before);
    for (const roastId of ["roast-a", "roast-b"])
      expect(runtime.repository.roast(roastId)).toMatchObject({
        technical: null,
        descriptive: null,
        preference: null,
        sourceClassification: "REAL_ARTIFACT",
      });
    runtime.repository.close();
  });

  it("refuses a second conclusion", async () => {
    const { databasePath, artifactRoot } = workspace("experiment-twice");
    const runtime = open(databasePath, artifactRoot);
    seedRoasts(runtime, ["roast-a", "roast-b"]);
    const created = await call(runtime.handle, "POST", "/api/experiments", {
      hypothesis: "A later drop adds body.",
      baselineRoastId: "roast-b",
      intendedChange: "Drop 10 seconds later.",
      roastId: "roast-a",
    });
    const path = `/api/experiments/${(created.body as { id: string }).id}/conclusion`;
    await call(runtime.handle, "POST", path, { conclusion: "SUPPORTS" });
    const again = await call(runtime.handle, "POST", path, { conclusion: "CONTRADICTS" });
    expect(again.response.status).toBe(422);
    runtime.repository.close();
  });
});

describe("deferred work is created deliberately", () => {
  it("creates nothing on its own when a roast is recorded and its artifact attached", async () => {
    const { databasePath, artifactRoot } = workspace("worklist-quiet");
    const runtime = open(databasePath, artifactRoot);
    runtime.repository.ensureRoast("roast-a", "REAL_ARTIFACT");
    await call(runtime.handle, "PATCH", "/api/roasts/roast-a/review/execution", {
      execution: "CLEAN",
    });
    await upload(runtime.handle, "roast-a", "curve.png", bytesOf("PNG-drop"));

    expect(runtime.repository.workItems()).toEqual([]);
    runtime.repository.close();
  });

  it("stores the roaster's own actionable time, and null when they gave none", async () => {
    const { databasePath, artifactRoot } = workspace("worklist-timing");
    let runtime = open(databasePath, artifactRoot);
    runtime.repository.ensureRoast("roast-a", "REAL_ARTIFACT");
    await call(runtime.handle, "POST", "/api/work-items", {
      kind: "TASTE_ROAST",
      roastId: "roast-a",
      actionableAt: "2026-09-08T09:00:00.000Z",
    });
    await call(runtime.handle, "POST", "/api/work-items", {
      kind: "CONTROLLED_COMPARISON",
      roastId: "roast-a",
    });

    runtime.repository.close();
    runtime = open(databasePath, artifactRoot);
    const items = runtime.repository.workItemsForRoast("roast-a");
    expect(items.map((item) => [item.kind, item.actionableAt])).toEqual([
      ["TASTE_ROAST", "2026-09-08T09:00:00.000Z"],
      // Null is "whenever", never a rest period the server made up.
      ["CONTROLLED_COMPARISON", null],
    ]);
    runtime.repository.close();
  });
});
