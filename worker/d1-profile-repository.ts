import type { MachineBatchProfile } from "../src/entities/roast/batch-profile";
import type { CalibrationRecord } from "../src/entities/roast/batch-profile-store";
import { all, first, guard, statement } from "./d1";

interface ProfileRow {
  profile_json: string;
}

const fromRow = (row: ProfileRow): MachineBatchProfile =>
  JSON.parse(row.profile_json) as MachineBatchProfile;

export class D1ProfileRepository {
  constructor(private readonly db: D1Database) {}

  close(): void {}

  async seed(profiles: readonly MachineBatchProfile[]): Promise<void> {
    if (profiles.length === 0) return;
    await this.db.batch(
      profiles.map((profile) =>
        statement(
          this.db,
          `INSERT OR IGNORE INTO machine_batch_profiles
             (id, machine_id, nominal_batch_size_g, revision, profile_json)
           VALUES (?, ?, ?, ?, ?)`,
          profile.id,
          profile.machineId,
          profile.nominalBatchSizeG,
          profile.revision,
          JSON.stringify(profile),
        ),
      ),
    );
  }

  async all(): Promise<MachineBatchProfile[]> {
    return (
      await all<ProfileRow>(
        this.db,
        "SELECT profile_json FROM machine_batch_profiles ORDER BY machine_id, nominal_batch_size_g",
      )
    ).map(fromRow);
  }

  async forMachineNamed(machineId: string): Promise<MachineBatchProfile[]> {
    return (
      await all<ProfileRow>(
        this.db,
        `SELECT profile_json FROM machine_batch_profiles
          WHERE machine_id = ? ORDER BY nominal_batch_size_g`,
        machineId,
      )
    ).map(fromRow);
  }

  async byId(id: string): Promise<MachineBatchProfile | null> {
    const row = await first<ProfileRow>(
      this.db,
      "SELECT profile_json FROM machine_batch_profiles WHERE id = ?",
      id,
    );
    return row ? fromRow(row) : null;
  }

  async approve(
    next: MachineBatchProfile,
    record: CalibrationRecord,
    approvedAt: string,
  ): Promise<void> {
    const guardId = `profile-${crypto.randomUUID()}`;
    const [assertRevision, removeGuard] = guard(
      this.db,
      guardId,
      "EXISTS (SELECT 1 FROM machine_batch_profiles WHERE id = ? AND revision = ?)",
      next.id,
      record.fromRevision,
    );
    try {
      await this.db.batch([
        assertRevision,
        statement(
          this.db,
          `UPDATE machine_batch_profiles SET revision = ?, profile_json = ?
            WHERE id = ? AND revision = ?`,
          next.revision,
          JSON.stringify(next),
          next.id,
          record.fromRevision,
        ),
        statement(
          this.db,
          `INSERT INTO profile_calibrations
             (id, profile_id, from_revision, to_revision, approved_at, record_json)
           VALUES (?, ?, ?, ?, ?, ?)`,
          `calibration-${next.id}-${record.toRevision}`,
          next.id,
          record.fromRevision,
          record.toRevision,
          approvedAt,
          JSON.stringify(record),
        ),
        removeGuard,
      ]);
    } catch {
      throw new Error(
        `profile ${next.id} is not at revision ${record.fromRevision} — reload the review`,
      );
    }
  }

  async calibrationsFor(profileId: string): Promise<CalibrationRecord[]> {
    const rows = await all<{ record_json: string }>(
      this.db,
      `SELECT record_json FROM profile_calibrations
        WHERE profile_id = ? ORDER BY approved_at, id`,
      profileId,
    );
    return rows.map((row) => JSON.parse(row.record_json) as CalibrationRecord);
  }
}
