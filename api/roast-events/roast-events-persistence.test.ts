import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  LegacyTimingMigrationError,
  canonicalEventFor,
  createRoastEventService,
  legacyTimingFromEvents,
  migrateLegacyRoastTiming,
} from "../../src/entities/roast/roast-event";
import { elapsedSeconds } from "../../src/features/roasts/lib/active-roast";
import { technicalEligibilityFor } from "../../src/entities/roast/evidence-eligibility";
import type {
  EventCaptureSource,
  RoastEvent,
  RoastMilestone,
} from "../../src/shared/api/contracts";
import { createRoastEventRestHandler } from "./rest";
import { SqliteRoastEventRepository } from "./sqlite-repository";
import { SqliteEmpiricalRepository } from "../empirical/sqlite-repository";

const CHARGE_AT = "2026-08-28T09:00:00.900Z";
const at = (seconds: number) =>
  new Date(Date.parse(CHARGE_AT) + seconds * 1000).toISOString();

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const open = (path: string) => {
  const repository = new SqliteRoastEventRepository(path);
  const service = createRoastEventService(repository);
  return {
    repository,
    service,
    handle: createRoastEventRestHandler(service),
  };
};

const request = async (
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
  return { response, body: (await response.json()) as unknown };
};

const post = (
  handle: (request: Request) => Promise<Response>,
  roastId: string,
  milestone: RoastMilestone,
  seconds: number,
  captureSource: Exclude<EventCaptureSource, "LEGACY_UNVERIFIED"> = "CAPTURED_LIVE",
  extra: Record<string, unknown> = {},
) =>
  request(handle, "POST", `/api/roasts/${roastId}/events`, {
    milestone,
    occurredAt: at(seconds),
    captureSource,
    ...extra,
  });

describe("durable local roast-event REST boundary", () => {
  it("survives restart with clock zero, both crack meanings, drop, and correction", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-events-"));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, "roast-log.sqlite");
    let runtime = open(databasePath);
    runtime.repository.ensureRoast("roast-live");

    // A client cannot even submit the server-owned offset.
    const suppliedOffset = await post(
      runtime.handle, "roast-live", "CHARGE", 0, "CAPTURED_LIVE", { atSeconds: 999 },
    );
    expect(suppliedOffset.response.status).toBe(400);
    const charged = await post(runtime.handle, "roast-live", "CHARGE", 0);
    expect(charged.response.status).toBe(200);
    expect(charged.body).toMatchObject({ milestone: "CHARGE", atSeconds: 0 });

    await post(runtime.handle, "roast-live", "FIRST_ISOLATED_CRACK", 480);
    const sustained = await post(
      runtime.handle,
      "roast-live",
      "FIRST_CRACK_START",
      511,
      "CAPTURED_LIVE",
      {
        observations: [
          { sensorId: "beadProbe", value: 196, unit: "CELSIUS" },
        ],
      },
    );
    expect(sustained.body).toMatchObject({ atSeconds: 511 });
    await post(runtime.handle, "roast-live", "DROP", 583);
    expect(runtime.repository.load("roast-live")?.status).toBe("RESTING");

    runtime.repository.close();
    runtime = open(databasePath);

    const afterRestart = await request(
      runtime.handle,
      "GET",
      "/api/roasts/roast-live/events",
    );
    expect(afterRestart.response.status).toBe(200);
    const events = afterRestart.body as RoastEvent[];
    expect(events.map((event) => event.milestone)).toEqual([
      "CHARGE",
      "FIRST_ISOLATED_CRACK",
      "FIRST_CRACK_START",
      "DROP",
    ]);
    expect(
      elapsedSeconds(events, Date.parse(CHARGE_AT) + 40_000),
    ).toBe(40);
    expect(legacyTimingFromEvents(events)).toEqual({
      firstCrackSeconds: 511,
      dropSeconds: 583,
    });
    expect(
      events.find((event) => event.milestone === "FIRST_CRACK_START")
        ?.observations,
    ).toEqual([{ sensorId: "beadProbe", value: 196, unit: "CELSIUS" }]);

    const crack = events.find(
      (event) => event.milestone === "FIRST_CRACK_START",
    )!;
    const corrected = await request(
      runtime.handle,
      "PATCH",
      `/api/roasts/roast-live/events/${crack.id}`,
      { occurredAt: at(496) },
    );
    expect(corrected.body).toMatchObject({
      atSeconds: 496,
      captureSource: "ENTERED_AFTERWARD",
      initialCaptureSource: "CAPTURED_LIVE",
    });

    runtime.repository.close();
    runtime = open(databasePath);
    expect(
      runtime.service
        .list("roast-live")
        .find((event) => event.id === crack.id),
    ).toMatchObject({
      atSeconds: 496,
      captureSource: "ENTERED_AFTERWARD",
      initialCaptureSource: "CAPTURED_LIVE",
      correctedAt: expect.any(String),
    });
    expect(runtime.repository.load("roast-live")?.status).toBe("RESTING");
    runtime.repository.close();
  });

  it("persists pre-charge ABORT as null elapsed and ABORTED without DROP", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-abort-"));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, "roast-log.sqlite");
    let runtime = open(databasePath);
    runtime.repository.ensureRoast("roast-abort");

    const result = await post(runtime.handle, "roast-abort", "ABORT", 12, "CAPTURED_LIVE", {
      abortReason: "WRONG_COFFEE",
    });
    expect(result.body).toMatchObject({ atSeconds: null, abortReason: "WRONG_COFFEE" });
    expect(runtime.repository.load("roast-abort")).toMatchObject({
      status: "ABORTED",
    });

    runtime.repository.close();
    runtime = open(databasePath);
    const aggregate = runtime.repository.load("roast-abort")!;
    expect(aggregate.status).toBe("ABORTED");
    expect(aggregate.events.some((event) => event.milestone === "DROP")).toBe(false);
    expect(aggregate.events[0]?.atSeconds).toBeNull();
    runtime.repository.close();
  });

  it("refuses duplicate live capture but retains another source observation", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-source-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("roast-source");
    await post(runtime.handle, "roast-source", "CHARGE", 0);
    await post(runtime.handle, "roast-source", "DRY_END", 300);

    const duplicate = await post(runtime.handle, "roast-source", "DRY_END", 301);
    expect(duplicate.response.status).toBe(422);
    expect(duplicate.body).toMatchObject({ error: { code: "INVALID_ACTION" } });

    const retrospective = await post(
      runtime.handle,
      "roast-source",
      "DRY_END",
      298,
      "ENTERED_AFTERWARD",
    );
    expect(retrospective.response.status).toBe(200);
    expect(
      runtime.service
        .list("roast-source")
        .filter((event) => event.milestone === "DRY_END"),
    ).toHaveLength(2);
    runtime.repository.close();
  });

  it("keeps INVALID_ACTION separate from NOT_FOUND and never fabricates zero", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-refusal-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("roast-known");

    const noCharge = await post(runtime.handle, "roast-known", "DRY_END", 300);
    expect(noCharge.response.status).toBe(422);
    expect(noCharge.body).toMatchObject({ error: { code: "INVALID_ACTION" } });
    expect(runtime.service.list("roast-known")).toEqual([]);

    const unknownRoast = await request(
      runtime.handle,
      "GET",
      "/api/roasts/roast-unknown/events",
    );
    expect(unknownRoast.response.status).toBe(404);
    expect(unknownRoast.body).toMatchObject({ error: { code: "NOT_FOUND" } });

    const unknownEvent = await request(
      runtime.handle,
      "PATCH",
      "/api/roasts/roast-known/events/event-unknown",
      { note: "x" },
    );
    expect(unknownEvent.response.status).toBe(404);
    expect(unknownEvent.body).toMatchObject({ error: { code: "NOT_FOUND" } });
    runtime.repository.close();
  });

  it("reflows every offset when CHARGE is corrected and never makes CHARGE negative", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-reflow-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("roast-reflow");
    const charge = await post(runtime.handle, "roast-reflow", "CHARGE", 0);
    await post(runtime.handle, "roast-reflow", "FIRST_CRACK_START", 500);

    const corrected = await request(
      runtime.handle,
      "PATCH",
      `/api/roasts/roast-reflow/events/${(charge.body as RoastEvent).id}`,
      { occurredAt: at(10) },
    );
    expect(corrected.body).toMatchObject({ atSeconds: 0 });
    expect(
      runtime.service
        .list("roast-reflow")
        .find((event) => event.milestone === "FIRST_CRACK_START")?.atSeconds,
    ).toBe(490);
    runtime.repository.close();
  });

  it("migrates scalar FC and DROP as exact, idempotent offset-only history", () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-legacy-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("roast-legacy", "RESTING");

    migrateLegacyRoastTiming(runtime.repository, "roast-legacy", {
      firstCrackSeconds: 510,
      dropSeconds: 590,
    }, "2026-08-28T10:00:00.000Z");
    migrateLegacyRoastTiming(runtime.repository, "roast-legacy", {
      firstCrackSeconds: 510,
      dropSeconds: 590,
    }, "2026-08-28T11:00:00.000Z");

    const events = runtime.service.list("roast-legacy");
    expect(events).toHaveLength(2);
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({
        milestone: "FIRST_CRACK_START", captureSource: "LEGACY_UNVERIFIED",
        occurredAt: null, atSeconds: 510,
      }),
      expect.objectContaining({
        milestone: "DROP", captureSource: "LEGACY_UNVERIFIED",
        occurredAt: null, atSeconds: 590,
      }),
    ]));
    expect(events.some((event) => event.milestone === "CHARGE")).toBe(false);
    expect(elapsedSeconds(events, Date.now())).toBeNull();
    runtime.repository.close();
  });

  it("never repairs invalid history and never lets it replace a real observation", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-legacy-precedence-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("roast-precedence");
    await post(runtime.handle, "roast-precedence", "CHARGE", 0);
    await post(runtime.handle, "roast-precedence", "FIRST_CRACK_START", 505);

    migrateLegacyRoastTiming(runtime.repository, "roast-precedence", {
      firstCrackSeconds: 510,
      dropSeconds: 590,
    }, "2026-08-28T10:00:00.000Z");
    const events = runtime.service.list("roast-precedence");
    expect(events.filter((event) => event.milestone === "FIRST_CRACK_START")).toHaveLength(1);
    expect(canonicalEventFor(events, "FIRST_CRACK_START")).toMatchObject({
      captureSource: "CAPTURED_LIVE", atSeconds: 505,
    });

    runtime.repository.ensureRoast("roast-invalid");
    expect(() => migrateLegacyRoastTiming(runtime.repository, "roast-invalid", {
      firstCrackSeconds: 600,
      dropSeconds: 590,
    }, "2026-08-28T10:00:00.000Z")).toThrow(LegacyTimingMigrationError);
    expect(runtime.service.list("roast-invalid")).toEqual([]);
    runtime.repository.close();
  });

  it("keeps the migration-only shape out of public event commands", async () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-legacy-public-"));
    temporaryDirectories.push(directory);
    const runtime = open(join(directory, "roast-log.sqlite"));
    runtime.repository.ensureRoast("roast-public");

    const legacy = await request(runtime.handle, "POST", "/api/roasts/roast-public/events", {
      milestone: "FIRST_CRACK_START",
      captureSource: "LEGACY_UNVERIFIED",
      occurredAt: null,
      atSeconds: 510,
    });
    expect(legacy.response.status).toBe(400);
    expect(runtime.service.list("roast-public")).toEqual([]);

    const missingTime = await request(runtime.handle, "POST", "/api/roasts/roast-public/events", {
      milestone: "CHARGE", captureSource: "CAPTURED_LIVE",
    });
    expect(missingTime.response.status).toBe(400);

    const suppliedOffset = await request(runtime.handle, "POST", "/api/roasts/roast-public/events", {
      milestone: "CHARGE", captureSource: "CAPTURED_LIVE",
      occurredAt: CHARGE_AT, atSeconds: 999,
    });
    expect(suppliedOffset.response.status).toBe(400);
    const charged = await request(runtime.handle, "POST", "/api/roasts/roast-public/events", {
      milestone: "CHARGE", captureSource: "CAPTURED_LIVE", occurredAt: CHARGE_AT,
    });
    expect(charged.body).toMatchObject({ atSeconds: 0 });
    runtime.repository.close();
  });

  it("does not upgrade capture history when the roast is later attested", () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-legacy-attestation-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "roast-log.sqlite");
    const runtime = open(path);
    runtime.repository.ensureRoast("roast-attested", "CUPPED");
    migrateLegacyRoastTiming(runtime.repository, "roast-attested", {
      firstCrackSeconds: 510, dropSeconds: 590,
    }, "2026-08-28T10:00:00.000Z");

    const empirical = new SqliteEmpiricalRepository(path);
    empirical.ensureRoast("roast-attested", "UNVERIFIED_HISTORICAL");
    expect(technicalEligibilityFor(
      "MACHINE_CALIBRATION", null, "UNVERIFIED_HISTORICAL",
    ).status).toBe("EXCLUDED");
    empirical.attestSource(
      {
        id: "attestation-1",
        roastId: "roast-attested",
        previousClassification: "UNVERIFIED_HISTORICAL",
        newClassification: "MANUALLY_ATTESTED_REAL",
        changedAt: "2026-08-29T09:00:00.000Z",
        note: "Found the original notebook page.",
      },
      null,
    );

    expect(runtime.service.list("roast-attested").map((event) => event.captureSource))
      .toEqual(["LEGACY_UNVERIFIED", "LEGACY_UNVERIFIED"]);
    empirical.close();
    runtime.repository.close();
  });
});

/**
 * ELAPSED EVIDENCE, REPORTED AFTERWARD.
 *
 * A roaster's display shows elapsed time. "First crack came 9:05 after charge"
 * is the fact they actually hold, and it is a complete one — it simply says
 * nothing about the wall clock. These prove it can be recorded as itself,
 * without a CHARGE being conjured to hold it.
 */
describe("entered-afterward elapsed timings", () => {
  const start = () => {
    const directory = mkdtempSync(join(tmpdir(), "roast-elapsed-"));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, "roast-log.sqlite");
    const runtime = open(databasePath);
    runtime.repository.ensureRoast("roast-elapsed");
    return { runtime, databasePath };
  };

  const elapsed = (
    handle: (request: Request) => Promise<Response>,
    milestone: RoastMilestone,
    atSeconds: number,
  ) =>
    request(handle, "POST", "/api/roasts/roast-elapsed/events", {
      milestone,
      atSeconds,
      captureSource: "ENTERED_AFTERWARD",
    });

  it("accepts first crack and drop with no CHARGE anywhere", async () => {
    const { runtime, databasePath } = start();

    const fc = await elapsed(runtime.handle, "FIRST_CRACK_START", 545);
    expect(fc.response.status).toBe(200);
    expect(fc.body).toMatchObject({
      milestone: "FIRST_CRACK_START",
      atSeconds: 545,
      occurredAt: null,
      captureSource: "ENTERED_AFTERWARD",
      initialCaptureSource: "ENTERED_AFTERWARD",
    });

    const drop = await elapsed(runtime.handle, "DROP", 595);
    expect(drop.response.status).toBe(200);
    expect(drop.body).toMatchObject({ atSeconds: 595, occurredAt: null });

    // Nothing was invented to tie them to, and the offsets survive a restart.
    runtime.repository.close();
    const reopened = open(databasePath);
    const listed = (await request(
      reopened.handle, "GET", "/api/roasts/roast-elapsed/events",
    )).body as { milestone: string; atSeconds: number; occurredAt: string | null }[];
    expect(listed.map((event) => event.milestone)).toEqual([
      "FIRST_CRACK_START",
      "DROP",
    ]);
    expect(listed.every((event) => event.occurredAt === null)).toBe(true);
    expect(listed.some((event) => event.milestone === "CHARGE")).toBe(false);
    reopened.repository.close();
  });

  it("gives phases and DTR from offsets alone", async () => {
    const { runtime } = start();
    await elapsed(runtime.handle, "FIRST_CRACK_START", 545);
    await elapsed(runtime.handle, "DROP", 595);

    const listed = (await request(
      runtime.handle, "GET", "/api/roasts/roast-elapsed/events",
    )).body as { milestone: string; atSeconds: number }[];
    const secondsOf = (milestone: string) =>
      listed.find((event) => event.milestone === milestone)!.atSeconds;

    // Development 50 s over a 595 s roast — arithmetic on stated offsets, with
    // no wall-clock time in the roast at all.
    expect(secondsOf("DROP") - secondsOf("FIRST_CRACK_START")).toBe(50);
    expect(secondsOf("DROP")).toBe(595);
    runtime.repository.close();
  });

  it("refuses live capture without an observed moment", async () => {
    const { runtime } = start();
    const forged = await request(
      runtime.handle, "POST", "/api/roasts/roast-elapsed/events",
      { milestone: "FIRST_CRACK_START", atSeconds: 545, captureSource: "CAPTURED_LIVE" },
    );
    expect(forged.response.status).toBe(400);
    runtime.repository.close();
  });

  it("refuses an elapsed CHARGE, which would be the synthetic observation itself", async () => {
    const { runtime } = start();
    const charge = await elapsed(runtime.handle, "CHARGE", 0);
    expect(charge.response.status).toBe(400);
    runtime.repository.close();
  });

  it("refuses a client that sends both a moment and an offset", async () => {
    const { runtime } = start();
    const both = await request(
      runtime.handle, "POST", "/api/roasts/roast-elapsed/events",
      {
        milestone: "FIRST_CRACK_START",
        occurredAt: CHARGE_AT,
        atSeconds: 999,
        captureSource: "ENTERED_AFTERWARD",
      },
    );
    expect(both.response.status).toBe(400);
    runtime.repository.close();
  });

  it("keeps a corrected elapsed timing entered afterward, and never live", async () => {
    const { runtime } = start();
    const created = (await elapsed(runtime.handle, "FIRST_CRACK_START", 545))
      .body as { id: string };

    const corrected = await request(
      runtime.handle, "PATCH", `/api/roasts/roast-elapsed/events/${created.id}`,
      { atSeconds: 550 },
    );
    expect(corrected.response.status).toBe(200);
    expect(corrected.body).toMatchObject({
      atSeconds: 550,
      occurredAt: null,
      captureSource: "ENTERED_AFTERWARD",
      initialCaptureSource: "ENTERED_AFTERWARD",
    });
    runtime.repository.close();
  });

  it("refuses to correct an elapsed observation with a wall-clock time", async () => {
    const { runtime } = start();
    const created = (await elapsed(runtime.handle, "FIRST_CRACK_START", 545))
      .body as { id: string };
    const wrong = await request(
      runtime.handle, "PATCH", `/api/roasts/roast-elapsed/events/${created.id}`,
      { occurredAt: CHARGE_AT },
    );
    // A correction changes the value, never the kind of evidence.
    expect(wrong.response.status).toBe(422);
    runtime.repository.close();
  });

  it("retracts cleanly, leaving no observation behind", async () => {
    const { runtime } = start();
    const created = (await elapsed(runtime.handle, "FIRST_CRACK_START", 545))
      .body as { id: string };
    const gone = await request(
      runtime.handle, "DELETE", `/api/roasts/roast-elapsed/events/${created.id}`,
    );
    expect(gone.response.status).toBe(200);
    expect(
      (await request(runtime.handle, "GET", "/api/roasts/roast-elapsed/events"))
        .body,
    ).toEqual([]);
    runtime.repository.close();
  });

  it("leaves a live roast's derived offsets exactly as they were", async () => {
    const { runtime } = start();
    runtime.repository.ensureRoast("roast-live-too");
    const live = (handle: typeof runtime.handle, milestone: RoastMilestone, seconds: number) =>
      request(handle, "POST", "/api/roasts/roast-live-too/events", {
        milestone,
        occurredAt: at(seconds),
        captureSource: "CAPTURED_LIVE",
      });

    await live(runtime.handle, "CHARGE", 0);
    const fc = await live(runtime.handle, "FIRST_CRACK_START", 516);
    // Still server-derived from the observed charge, still CAPTURED_LIVE.
    expect(fc.body).toMatchObject({
      atSeconds: 516,
      occurredAt: at(516),
      captureSource: "CAPTURED_LIVE",
    });
    runtime.repository.close();
  });
});
