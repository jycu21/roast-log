import type { RoastStatusValue } from "../src/entities/roast/status";
import {
  createRoastEventService,
  type RoastEventAggregate,
  type RoastEventRepository,
} from "../src/entities/roast/roast-event";
import { RoastEventSchema, type RoastEvent } from "../src/shared/api/contracts";
import { ConcurrentWriteConflict } from "../api/awaitable";
import { all, first, guard, statement } from "./d1";

interface EventRow {
  id: string;
  roast_id: string;
  milestone: string;
  at_seconds: number | null;
  occurred_at: string | null;
  recorded_at: string;
  capture_source: string;
  initial_capture_source: string;
  corrected_at: string | null;
  retracted_at: string | null;
  observations_json: string;
  abort_reason: string | null;
  note: string | null;
}

const eventFromRow = (row: EventRow): RoastEvent => RoastEventSchema.parse({
  id: row.id, roastId: row.roast_id, milestone: row.milestone,
  atSeconds: row.at_seconds, occurredAt: row.occurred_at, recordedAt: row.recorded_at,
  captureSource: row.capture_source, initialCaptureSource: row.initial_capture_source,
  correctedAt: row.corrected_at, retractedAt: row.retracted_at,
  observations: JSON.parse(row.observations_json), abortReason: row.abort_reason,
  note: row.note,
});

export class D1RoastEventRepository {
  constructor(private readonly db: D1Database) {}

  async load(roastId: string): Promise<{
    aggregate: RoastEventAggregate;
    revision: number;
  } | null> {
    const roast = await first<{ id: string; status: RoastStatusValue; revision: number }>(
      this.db, `SELECT r.id, r.status, COALESCE(v.revision, 0) AS revision
        FROM roasts r LEFT JOIN roast_event_aggregate_revisions v ON v.roast_id = r.id
        WHERE r.id = ?`, roastId,
    );
    if (!roast) return null;
    const rows = await all<EventRow>(this.db, `SELECT id, roast_id, milestone,
      at_seconds, occurred_at, recorded_at, capture_source, initial_capture_source,
      corrected_at, retracted_at, observations_json, abort_reason, note
      FROM roast_events WHERE roast_id = ? ORDER BY at_seconds, occurred_at, id`, roastId);
    return {
      aggregate: { roastId: roast.id, status: roast.status, events: rows.map(eventFromRow) },
      revision: roast.revision,
    };
  }

  async save(aggregate: RoastEventAggregate, expectedRevision: number): Promise<void> {
    const guardId = `events-${crypto.randomUUID()}`;
    const [assertRoast, removeGuard] = guard(
      this.db,
      guardId,
      `EXISTS (SELECT 1 FROM roasts WHERE id = ?)
       AND COALESCE((SELECT revision FROM roast_event_aggregate_revisions
                     WHERE roast_id = ?), 0) = ?`,
      aggregate.roastId,
      aggregate.roastId,
      expectedRevision,
    );
    try {
      await this.db.batch([
        assertRoast,
        statement(this.db, "UPDATE roasts SET status = ? WHERE id = ?", aggregate.status, aggregate.roastId),
        statement(this.db, "DELETE FROM roast_events WHERE roast_id = ?", aggregate.roastId),
        ...aggregate.events.map((event) => statement(this.db, `INSERT INTO roast_events (
          id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
          capture_source, initial_capture_source, corrected_at, retracted_at,
          observations_json, abort_reason, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        event.id, event.roastId, event.milestone, event.atSeconds, event.occurredAt,
        event.recordedAt, event.captureSource, event.initialCaptureSource,
        event.correctedAt, event.retractedAt ?? null, JSON.stringify(event.observations),
        event.abortReason, event.note)),
        statement(this.db, `INSERT INTO roast_event_aggregate_revisions (roast_id, revision)
          VALUES (?, ?) ON CONFLICT(roast_id) DO UPDATE SET revision = excluded.revision`,
        aggregate.roastId, expectedRevision + 1),
        removeGuard,
      ]);
    } catch (error) {
      const current = await first<{ revision: number }>(this.db,
        "SELECT revision FROM roast_event_aggregate_revisions WHERE roast_id = ?",
        aggregate.roastId);
      if ((current?.revision ?? 0) !== expectedRevision)
        throw new ConcurrentWriteConflict(
          `Roast ${aggregate.roastId} events changed while this request was being saved.`,
        );
      throw error;
    }
  }
}

/**
 * Reuses the existing synchronous domain service against a one-request
 * aggregate, then persists the captured aggregate through D1 atomically.
 */
export const createD1RoastEventService = (
  repository: D1RoastEventRepository,
  options: { now?: () => string } = {},
) => {
  const invoke = async <T>(
    roastId: string,
    action: (service: ReturnType<typeof createRoastEventService>) => T,
  ): Promise<T> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const loaded = await repository.load(roastId);
      let aggregate = loaded?.aggregate ?? null;
      let saved: RoastEventAggregate | null = null;
      const memory: RoastEventRepository = {
        load: () => aggregate,
        save: (next) => { aggregate = structuredClone(next); saved = structuredClone(next); },
        nextEventId: () => `event-${crypto.randomUUID()}`,
      };
      const result = action(createRoastEventService(memory, options));
      if (!saved) return result;
      try {
        await repository.save(saved, loaded?.revision ?? 0);
        return result;
      } catch (error) {
        if (!(error instanceof ConcurrentWriteConflict) || attempt === 2) throw error;
      }
    }
    throw new ConcurrentWriteConflict(`Roast ${roastId} events are changing too quickly.`);
  };
  return {
    list: (roastId: string) => invoke(roastId, (service) => service.list(roastId)),
    record: (roastId: string, input: Parameters<ReturnType<typeof createRoastEventService>["record"]>[1]) =>
      invoke(roastId, (service) => service.record(roastId, input)),
    correct: (roastId: string, eventId: string,
      input: Parameters<ReturnType<typeof createRoastEventService>["correct"]>[2]) =>
      invoke(roastId, (service) => service.correct(roastId, eventId, input)),
    retract: (roastId: string, eventId: string) =>
      invoke(roastId, (service) => service.retract(roastId, eventId)),
  };
};
