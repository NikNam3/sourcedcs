// sot_sim.mission: the one current mission, a single row. save runs inside the sim.mission change's transaction;
// saveLastAt writes only the high-water mark, with no event.

import type { Db } from '../db/db.ts';

export type MissionReason = 'FIRST' | 'MISSION_START' | 'MISSION_CHANGED' | 'CLOCK_STEP_BACK';
export type MissionReset = 'YES' | 'NO' | 'PENDING';

export type SimMission = {
  id: string;
  seq: number;
  reason: MissionReason;
  theater: string;
  fingerprint: string | null;
  startedZuluMs: number | null;
  reset: MissionReset;
};

export type StoredMission = { mission: SimMission; lastAtZuluMs: number | null; startedWallAt: string };

export type MissionStore = {
  load(): Promise<StoredMission | null>;
  save(tx: Db, m: SimMission, startedWallAt: string): Promise<void>;
  saveLastAt(ms: number): Promise<void>;
};

type MissionRow = {
  id: string;
  seq: number;
  reason: MissionReason;
  theater: string;
  fingerprint: string | null;
  started_zulu_ms: number | null;
  reset: MissionReset;
  last_at_zulu_ms: number | null;
  started_wall_at: Date | string;
};

export function createMissionStore(db: Db): MissionStore {
  return {
    async load() {
      const { rows } = await db.query<MissionRow>('select * from sot_sim.mission');
      const row = rows[0];
      if (row === undefined) return null;
      return {
        mission: {
          id: row.id,
          seq: row.seq,
          reason: row.reason,
          theater: row.theater,
          fingerprint: row.fingerprint,
          startedZuluMs: row.started_zulu_ms,
          reset: row.reset,
        },
        lastAtZuluMs: row.last_at_zulu_ms,
        startedWallAt: new Date(row.started_wall_at).toISOString(),
      };
    },

    // The same id keeps its high-water mark; a new id starts without one, as it belonged to the mission before.
    async save(tx, m, startedWallAt) {
      await tx.query(
        'insert into sot_sim.mission ' +
          '(id, seq, reason, theater, fingerprint, started_zulu_ms, reset, last_at_zulu_ms, started_wall_at) ' +
          'values ($1, $2, $3, $4, $5, $6, $7, null, $8) ' +
          'on conflict (one_row) do update set id = excluded.id, seq = excluded.seq, reason = excluded.reason, ' +
          'theater = excluded.theater, fingerprint = excluded.fingerprint, ' +
          'started_zulu_ms = excluded.started_zulu_ms, reset = excluded.reset, ' +
          'last_at_zulu_ms = case when sot_sim.mission.id = excluded.id then sot_sim.mission.last_at_zulu_ms end, ' +
          'started_wall_at = excluded.started_wall_at',
        [m.id, m.seq, m.reason, m.theater, m.fingerprint, m.startedZuluMs, m.reset, startedWallAt],
      );
    },

    async saveLastAt(ms) {
      await db.query('update sot_sim.mission set last_at_zulu_ms = $1', [ms]);
    },
  };
}
