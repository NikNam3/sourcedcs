// sim.weather (V26-PLAN-4A step 1, ADR 0186): the current mission's weather, read at every load (wire-sim.ts calls
// noteLoad after the mission tracker's), stored with the mission it belongs to, and answered with its sky resolved
// against the weather.cloud-presets records.
//
// A load commits only when the mission or the weather differs from the stored row; a failed Eval (no fields) changes
// nothing. The answer is NONE with a reason, never another mission's weather or a default:
//   NO_MISSION           no current mission
//   NO_WEATHER           nothing read for the current mission yet
//   WEATHER_UNREADABLE   the mission's weather lacks a field the SOT reads (logged with the field)
// A cloud-presets change can change the sky of the stored weather, so it is announced as a sim.weather change too:
// readers follow one topic. Each event's payload is `{ missionId }`; readers read the answer again.
// Calls run one at a time, in the order they were made.

import { none, ok, type Answer } from '../../answer.ts';
import { recordChange } from '../../changes.ts';
import { SOT_APP_ID } from '../../config.ts';
import type { Db } from '../../db/db.ts';
import { PRESETS_ITEM, readPresets, WEATHER_DOMAIN } from '../../domains/weather/domain.ts';
import { topicOf } from '../../domains/registry.ts';
import { describeError } from '../../error-log.ts';
import type { Hub } from '../../stream/hub.ts';
import { type MissionWeather, parseMissionWeather } from './mission-weather.ts';
import { resolveSky, type Sky } from './sky.ts';
import { type StoredWeather, weatherStore } from './weather-store.ts';

export const WEATHER_TOPIC = 'sim.weather';

export type SimWeather = Omit<MissionWeather, 'clouds'> & { missionId: string; sky: Sky };

export type WeatherTracker = {
  /** The load's `weather` field (undefined when the Eval failed), for the mission current now. */
  noteLoad(raw: unknown): Promise<void>;
  answer(): Promise<Answer<SimWeather>>;
  /** Resolves once every call made so far has run (tests). */
  settled(): Promise<void>;
  stop(): void;
};

export type WeatherDeps = {
  db: Db;
  hub: Pick<Hub, 'publish' | 'subscribe'>;
  missionId: () => string | null;
  wallNow?: () => number;
};

// jsonb keeps its own key order, so a stored weather is compared with its keys sorted.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, canonical(object[key])]),
  );
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export function createWeatherTracker({ db, hub, missionId, wallNow = () => Date.now() }: WeatherDeps): WeatherTracker {
  let queue: Promise<void> = Promise.resolve();
  const run = (what: string, fn: () => Promise<void>): Promise<void> => {
    queue = queue.then(fn).catch((error: unknown) => {
      console.error(`sim weather: ${what} failed: ${describeError(error)}`);
    });
    return queue;
  };

  const commit = (stored: StoredWeather, cause: string): Promise<unknown> =>
    recordChange(db, {
      topic: WEATHER_TOPIC,
      app: SOT_APP_ID,
      actor: { sub: null, name: null },
      body: { cause, missionId: stored.missionId },
      apply: async (tx) => {
        await weatherStore.save(tx, stored);
        return { payload: { missionId: stored.missionId } };
      },
      hub,
    });

  async function load(raw: unknown): Promise<void> {
    const id = missionId();
    if (id === null || raw === undefined) return;
    const parsed = parseMissionWeather(raw);
    const readWallAt = new Date(wallNow()).toISOString();
    const next: StoredWeather = parsed.ok
      ? { missionId: id, weather: parsed.value, problem: null, readWallAt }
      : { missionId: id, weather: null, problem: parsed.detail, readWallAt };
    const stored = await weatherStore.load(db);
    if (
      stored !== null &&
      stored.missionId === id &&
      sameJson(stored.weather, next.weather) &&
      stored.problem === next.problem
    )
      return;
    if (!parsed.ok) console.error(`sim weather: mission ${id}'s weather is unreadable: ${parsed.detail}`);
    await commit(next, 'load');
  }

  // The presets changed: the stored weather's sky may have, so its row is announced again, unchanged.
  async function presetsChanged(): Promise<void> {
    const stored = await weatherStore.load(db);
    if (stored?.weather?.clouds.preset == null) return;
    await commit(stored, 'cloud-presets');
  }

  const unsubscribe = hub.subscribe([topicOf(WEATHER_DOMAIN, PRESETS_ITEM)], () => {
    void run('announcing a cloud-presets change', presetsChanged);
  });

  return {
    noteLoad: (raw) => run('a load', () => load(raw)),
    async answer() {
      const id = missionId();
      if (id === null) return none('NO_MISSION');
      const stored = await weatherStore.load(db);
      if (stored === null || stored.missionId !== id) return none('NO_WEATHER');
      if (stored.weather === null) return none('WEATHER_UNREADABLE');
      const { clouds, ...rest } = stored.weather;
      const sky = resolveSky(clouds, await readPresets(db));
      return ok({ missionId: id, ...rest, sky }, new Date(stored.readWallAt));
    },
    settled: () => queue,
    stop: unsubscribe,
  };
}
