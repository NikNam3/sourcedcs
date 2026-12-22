// The sim's composition: buildSim makes the clock, the mission tracker (its commits go through the change pipeline
// as topic sim.mission, app sot), the weather tracker (sim.weather, sim/weather/) and the domain; wireSim feeds them
// from the DCS link.

import { randomUUID } from 'node:crypto';

import { recordChange } from '../changes.ts';
import { SOT_APP_ID } from '../config.ts';
import type { Db } from '../db/db.ts';
import type { Domain } from '../domains/registry.ts';
import { describeError } from '../error-log.ts';
import type { Hub } from '../stream/hub.ts';
import { createSimClock, type SimClock } from './clock.ts';
import type { DcsLink } from './dcs-link.ts';
import { missionFingerprint } from './fingerprint.ts';
import { createMissionStore } from './mission-store.ts';
import { createMissionTracker, type MissionTracker } from './mission.ts';
import { createSimDomain } from './sim-domain.ts';
import { createWeatherTracker, type WeatherTracker } from './weather/weather-tracker.ts';

export const MISSION_TOPIC = 'sim.mission';

export type Sim = { clock: SimClock; tracker: MissionTracker; weather: WeatherTracker; domain: Domain };

export type SimDeps = {
  db: Db;
  hub: Pick<Hub, 'publish' | 'subscribe'>;
  /** The theaters' UTC offsets as they are now (followUtcOffsets). */
  offsets: () => ReadonlyMap<string, number>;
  monoNow?: () => number;
  wallNow?: () => number;
};

// The tracker still needs init() before it acts on anything.
export function buildSim({
  db,
  hub,
  offsets,
  monoNow = () => performance.now(),
  wallNow = () => Date.now(),
}: SimDeps): Sim {
  const clock = createSimClock({ offsets, monoNow, wallNow });
  const store = createMissionStore(db);
  const tracker = createMissionTracker({
    store,
    async commit(m, startedWallAt) {
      await recordChange(db, {
        topic: MISSION_TOPIC,
        app: SOT_APP_ID,
        actor: { sub: null, name: null },
        body: m,
        apply: async (tx) => {
          await store.save(tx, m, startedWallAt);
          return { payload: m };
        },
        hub,
      });
    },
    zuluNow: () => clock.zuluNow(),
    wallNow,
    newId: randomUUID,
  });
  const weather = createWeatherTracker({
    db,
    hub,
    missionId: () => tracker.current()?.id ?? null,
    utcOffsetHours: () => {
      const theater = tracker.current()?.theater;
      return theater === undefined ? null : (offsets().get(theater) ?? null);
    },
    wallNow,
  });
  return { clock, tracker, weather, domain: createSimDomain({ clock, tracker, weather }) };
}

export type WireSimDeps = {
  link: Pick<DcsLink, 'on'>;
  clock: Pick<SimClock, 'forget' | 'sample' | 'setTheater' | 'setLink'>;
  tracker: Pick<MissionTracker, 'noteMissionStart' | 'observeClock' | 'noteLoad'>;
  weather: Pick<WeatherTracker, 'noteLoad'>;
};

export function wireSim({ link, clock, tracker, weather }: WireSimDeps): void {
  // The sample belonged to the mission before, and the tracker must not read the old clock against the new one.
  link.on('mission-start', () => {
    clock.forget();
    tracker.noteMissionStart();
  });
  link.on('time', (datetime) => {
    clock.sample(datetime);
    tracker.observeClock().catch(logFailure('observing the sim clock'));
  });
  link.on('load', (theater, fields) => {
    clock.setTheater(theater);
    if (theater === null) return;
    // The weather belongs to the mission the load is part of, so it is noted once the tracker has noted the load.
    tracker
      .noteLoad(theater, missionFingerprint(theater, fields))
      .then(() => weather.noteLoad(fields?.weather, { date: fields?.date, start_time: fields?.start_time }))
      .catch(logFailure('a mission load'));
  });
  link.on('link', (up) => {
    clock.setLink(up);
  });
}

// A failed commit is not retried here: the next load or clock reading tries again.
function logFailure(what: string): (error: unknown) => void {
  return (error) => {
    console.error(`sim: ${what} failed: ${describeError(error)}`);
  };
}
