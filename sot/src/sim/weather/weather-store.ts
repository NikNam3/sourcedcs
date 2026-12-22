// sot_sim.weather: the weather of the one current mission, a single row (migrations/sim/0002_weather.sql). save runs
// inside the sim.weather change's transaction.

import type { Db } from '../../db/db.ts';
import type { MissionWeather } from './mission-weather.ts';

export type StoredWeather =
  | { missionId: string; weather: MissionWeather; problem: null; readWallAt: string }
  | { missionId: string; weather: null; problem: string; readWallAt: string };

type WeatherRow = {
  mission_id: string;
  weather: MissionWeather | null;
  problem: string | null;
  read_wall_at: Date | string;
};

export type WeatherStore = {
  load(db: Db): Promise<StoredWeather | null>;
  save(tx: Db, stored: StoredWeather): Promise<void>;
};

export const weatherStore: WeatherStore = {
  async load(db) {
    const { rows } = await db.query<WeatherRow>('select * from sot_sim.weather');
    const row = rows[0];
    if (row === undefined) return null;
    const readWallAt = new Date(row.read_wall_at).toISOString();
    if (row.weather === null)
      return { missionId: row.mission_id, weather: null, problem: row.problem ?? '', readWallAt };
    return { missionId: row.mission_id, weather: row.weather, problem: null, readWallAt };
  },

  async save(tx, stored) {
    await tx.query(
      'insert into sot_sim.weather (mission_id, weather, problem, read_wall_at) values ($1, $2::jsonb, $3, $4) ' +
        'on conflict (one_row) do update set mission_id = excluded.mission_id, weather = excluded.weather, ' +
        'problem = excluded.problem, read_wall_at = excluded.read_wall_at',
      [
        stored.missionId,
        stored.weather === null ? null : JSON.stringify(stored.weather),
        stored.problem,
        stored.readWallAt,
      ],
    );
  },
};
