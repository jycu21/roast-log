import { DatabaseSync } from "node:sqlite";

import type { RoastStatusValue } from "../../src/entities/roast/status";
import type {
  RoastEventAggregate,
  RoastEventRepository,
} from "../../src/entities/roast/roast-event";
import { RoastEventSchema, type RoastEvent } from "../../src/shared/api/contracts";

const MIGRATION = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS roasts (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (
      status IN ('DRAFT', 'RESTING', 'READY', 'CUPPED', 'ABORTED')
    )
  );

`;

const EVENT_TABLE = `
  CREATE TABLE roast_events (
    id TEXT PRIMARY KEY,
    roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
    milestone TEXT NOT NULL CHECK (
      milestone IN (
        'CHARGE', 'DRY_END', 'FIRST_ISOLATED_CRACK',
        'FIRST_CRACK_START', 'DROP', 'ABORT'
      )
    ),
    at_seconds INTEGER,
    occurred_at TEXT,
    recorded_at TEXT NOT NULL,
    capture_source TEXT NOT NULL CHECK (
      capture_source IN (
        'CAPTURED_LIVE', 'ENTERED_AFTERWARD',
        'IMPORTED_ARTIFACT', 'LEGACY_UNVERIFIED'
      )
    ),
    initial_capture_source TEXT NOT NULL CHECK (
      initial_capture_source IN (
        'CAPTURED_LIVE', 'ENTERED_AFTERWARD',
        'IMPORTED_ARTIFACT', 'LEGACY_UNVERIFIED'
      )
    ),
    corrected_at TEXT,
    retracted_at TEXT,
    observations_json TEXT NOT NULL,
    abort_reason TEXT,
    note TEXT,
    -- Three legitimate shapes, and nothing in between. See migration 0004.
    CONSTRAINT roast_events_offset_shape CHECK (
      (
        capture_source = 'LEGACY_UNVERIFIED'
        AND initial_capture_source = 'LEGACY_UNVERIFIED'
        AND occurred_at IS NULL
        AND at_seconds IS NOT NULL
        AND at_seconds >= 0
        AND milestone IN ('FIRST_CRACK_START', 'DROP')
        AND corrected_at IS NULL
      ) OR (
        capture_source = 'ENTERED_AFTERWARD'
        AND initial_capture_source = 'ENTERED_AFTERWARD'
        AND occurred_at IS NULL
        AND at_seconds IS NOT NULL
        AND at_seconds >= 0
        AND milestone IN (
          'DRY_END', 'FIRST_ISOLATED_CRACK', 'FIRST_CRACK_START', 'DROP'
        )
      ) OR (
        capture_source != 'LEGACY_UNVERIFIED'
        AND initial_capture_source != 'LEGACY_UNVERIFIED'
        AND occurred_at IS NOT NULL
      )
    )
  );
`;

const EVENT_INDEXES = `
  -- Active double-click protection, and only that. An imported or explicitly
  -- retrospective observation of the same semantic milestone is retainable.
  CREATE UNIQUE INDEX IF NOT EXISTS roast_events_one_live_observation
    ON roast_events(roast_id, milestone)
    WHERE initial_capture_source = 'CAPTURED_LIVE';

  CREATE INDEX IF NOT EXISTS roast_events_by_roast_occurred
    ON roast_events(roast_id, at_seconds, occurred_at, id);
`;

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

const eventFromRow = (row: EventRow): RoastEvent =>
  RoastEventSchema.parse({
    id: row.id,
    roastId: row.roast_id,
    milestone: row.milestone,
    atSeconds: row.at_seconds,
    occurredAt: row.occurred_at,
    recordedAt: row.recorded_at,
    captureSource: row.capture_source,
    initialCaptureSource: row.initial_capture_source,
    correctedAt: row.corrected_at,
    retractedAt: row.retracted_at,
    observations: JSON.parse(row.observations_json) as unknown,
    abortReason: row.abort_reason,
    note: row.note,
  });

/** Durable local adapter. The in-memory store remains confined to src/test. */
export class SqliteRoastEventRepository implements RoastEventRepository {
  readonly #database: DatabaseSync;

  constructor(path: string) {
    this.#database = new DatabaseSync(path);
    this.#database.exec(MIGRATION);
    this.#ensureEventSchema();
  }

  close(): void {
    this.#database.close();
  }

  /** Local persistence bootstrap; the full API creates roasts elsewhere. */
  ensureRoast(roastId: string, status: RoastStatusValue = "DRAFT"): void {
    this.#database
      .prepare("INSERT OR IGNORE INTO roasts (id, status) VALUES (?, ?)")
      .run(roastId, status);
  }

  load(roastId: string): RoastEventAggregate | null {
    const roast = this.#database
      .prepare("SELECT id, status FROM roasts WHERE id = ?")
      .get(roastId) as { id: string; status: RoastStatusValue } | undefined;
    if (!roast) return null;
    const rows = this.#database
      .prepare(
        `SELECT id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
                capture_source, initial_capture_source, corrected_at, retracted_at,
                observations_json, abort_reason, note
           FROM roast_events
          WHERE roast_id = ?
          ORDER BY at_seconds, occurred_at, id`,
      )
      .all(roastId) as unknown as EventRow[];
    return {
      roastId: roast.id,
      status: roast.status,
      events: rows.map(eventFromRow),
    };
  }

  save(aggregate: RoastEventAggregate): void {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const changed = this.#database
        .prepare("UPDATE roasts SET status = ? WHERE id = ?")
        .run(aggregate.status, aggregate.roastId);
      if (changed.changes !== 1)
        throw new Error(`No roast ${aggregate.roastId}`);

      this.#database
        .prepare("DELETE FROM roast_events WHERE roast_id = ?")
        .run(aggregate.roastId);
      const insert = this.#database.prepare(`
        INSERT INTO roast_events (
          id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
          capture_source, initial_capture_source, corrected_at, retracted_at,
          observations_json, abort_reason, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const event of aggregate.events)
        insert.run(
          event.id,
          event.roastId,
          event.milestone,
          event.atSeconds,
          event.occurredAt,
          event.recordedAt,
          event.captureSource,
          event.initialCaptureSource,
          event.correctedAt,
          event.retractedAt ?? null,
          JSON.stringify(event.observations),
          event.abortReason,
          event.note,
        );
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  nextEventId(): string {
    return `event-${crypto.randomUUID()}`;
  }

  #ensureEventSchema(): void {
    const existing = this.#database
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'roast_events'")
      .get() as { sql: string } | undefined;
    if (!existing) {
      this.#database.exec(EVENT_TABLE);
      this.#database.exec(EVENT_INDEXES);
      return;
    }
    if (
      existing.sql.includes("roast_events_legacy_offset_shape") &&
      existing.sql.includes("retracted_at")
    ) {
      this.#database.exec(EVENT_INDEXES);
      return;
    }

    // Existing databases had occurred_at NOT NULL. Rebuild once so the new
    // nullable column remains guarded by the explicit legacy-only CHECK.
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      this.#database.exec("DROP INDEX IF EXISTS roast_events_one_live_observation");
      this.#database.exec("DROP INDEX IF EXISTS roast_events_by_roast_occurred");
      this.#database.exec("ALTER TABLE roast_events RENAME TO roast_events_before_legacy_offsets");
      this.#database.exec(EVENT_TABLE);
      this.#database.exec(`
        INSERT INTO roast_events (
          id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
          capture_source, initial_capture_source, corrected_at, retracted_at,
          observations_json, abort_reason, note
        )
        SELECT id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
               capture_source, initial_capture_source, corrected_at, NULL,
               observations_json, abort_reason, note
          FROM roast_events_before_legacy_offsets
      `);
      this.#database.exec("DROP TABLE roast_events_before_legacy_offsets");
      this.#database.exec(EVENT_INDEXES);
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }
}
