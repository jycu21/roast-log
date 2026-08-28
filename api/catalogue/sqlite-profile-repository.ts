import { DatabaseSync } from "node:sqlite";

import type { MachineBatchProfile } from "../../src/entities/roast/batch-profile";
import type { CalibrationRecord } from "../../src/entities/roast/batch-profile-store";

/**
 * Durable machine batch profiles, and the calibrations that changed them.
 *
 * The profile is stored AS ONE DOCUMENT. Its shape belongs to the domain —
 * charge targets per bias, an authored sequence, patches, a batch prior — and
 * shredding that into thirty columns would put a second, weaker copy of the
 * model in SQL that then has to be kept in step by hand. What SQL owns here is
 * identity, ownership and revision: the three things queries and optimistic
 * concurrency actually need.
 *
 * WITHOUT THIS THE RUNTIME HAS NO PROFILES. They used to live in the mock's
 * memory, which meant an approved calibration survived exactly as long as the
 * tab did — a second authority quietly disagreeing with the database beside it.
 */

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS machine_batch_profiles (
    id TEXT PRIMARY KEY,
    machine_id TEXT NOT NULL,
    nominal_batch_size_g INTEGER NOT NULL,
    revision INTEGER NOT NULL,
    profile_json TEXT NOT NULL
  );

  /*
   * Every approved calibration, append-only.
   *
   * The profile says what the machine's numbers ARE; this says who changed
   * which one, from what, and on what evidence. A default with no such row
   * behind it is a number nobody can account for.
   */
  CREATE TABLE IF NOT EXISTS profile_calibrations (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES machine_batch_profiles(id),
    from_revision INTEGER NOT NULL,
    to_revision INTEGER NOT NULL,
    approved_at TEXT NOT NULL,
    record_json TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS machine_batch_profiles_by_machine
    ON machine_batch_profiles(machine_id, nominal_batch_size_g);
  CREATE INDEX IF NOT EXISTS profile_calibrations_by_profile
    ON profile_calibrations(profile_id, approved_at, id);
`;

interface ProfileRow {
  id: string;
  machine_id: string;
  revision: number;
  profile_json: string;
}

const fromRow = (row: ProfileRow): MachineBatchProfile =>
  JSON.parse(row.profile_json) as MachineBatchProfile;

export class SqliteProfileRepository {
  readonly #database: DatabaseSync;

  constructor(path: string) {
    this.#database = new DatabaseSync(path);
    this.#database.exec(MIGRATION);
  }

  close(): void {
    this.#database.close();
  }

  /**
   * Put the authored starting profiles in place, once.
   *
   * INSERT OR IGNORE, deliberately: this runs on every boot, and a calibrated
   * profile must never be reset to its authored values by starting the app.
   */
  seed(profiles: readonly MachineBatchProfile[]): void {
    const insert = this.#database.prepare(`
      INSERT OR IGNORE INTO machine_batch_profiles (
        id, machine_id, nominal_batch_size_g, revision, profile_json
      ) VALUES (?, ?, ?, ?, ?)
    `);
    for (const profile of profiles)
      insert.run(
        profile.id,
        profile.machineId,
        profile.nominalBatchSizeG,
        profile.revision,
        JSON.stringify(profile),
      );
  }

  all(): MachineBatchProfile[] {
    const rows = this.#database
      .prepare(
        "SELECT * FROM machine_batch_profiles ORDER BY machine_id, nominal_batch_size_g",
      )
      .all() as unknown as ProfileRow[];
    return rows.map(fromRow);
  }

  /** Authored configuration keys profiles by machine NAME. See the REST layer. */
  forMachineNamed(machineId: string): MachineBatchProfile[] {
    const rows = this.#database
      .prepare(`
        SELECT * FROM machine_batch_profiles
         WHERE machine_id = ? ORDER BY nominal_batch_size_g
      `)
      .all(machineId) as unknown as ProfileRow[];
    return rows.map(fromRow);
  }

  byId(id: string): MachineBatchProfile | null {
    const row = this.#database
      .prepare("SELECT * FROM machine_batch_profiles WHERE id = ?")
      .get(id) as unknown as ProfileRow | undefined;
    return row ? fromRow(row) : null;
  }

  /**
   * Store an approved calibration and the profile it produced, together.
   *
   * The UPDATE is guarded by the revision the caller read, so two approvals
   * racing on one profile cannot both win — the loser is refused and reloads,
   * which is the rule `approveCalibration` already enforces in the domain.
   */
  approve(
    next: MachineBatchProfile,
    record: CalibrationRecord,
    approvedAt: string,
  ): void {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const changed = this.#database
        .prepare(`
          UPDATE machine_batch_profiles
             SET revision = ?, profile_json = ?
           WHERE id = ? AND revision = ?
        `)
        .run(next.revision, JSON.stringify(next), next.id, record.fromRevision);
      if (changed.changes !== 1)
        throw new Error(
          `profile ${next.id} is not at revision ${record.fromRevision} — reload the review`,
        );
      this.#database
        .prepare(`
          INSERT INTO profile_calibrations (
            id, profile_id, from_revision, to_revision, approved_at, record_json
          ) VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(
          `calibration-${next.id}-${record.toRevision}`,
          next.id,
          record.fromRevision,
          record.toRevision,
          approvedAt,
          JSON.stringify(record),
        );
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  calibrationsFor(profileId: string): CalibrationRecord[] {
    const rows = this.#database
      .prepare(`
        SELECT record_json FROM profile_calibrations
         WHERE profile_id = ? ORDER BY approved_at, id
      `)
      .all(profileId) as unknown as { record_json: string }[];
    return rows.map((row) => JSON.parse(row.record_json) as CalibrationRecord);
  }
}
