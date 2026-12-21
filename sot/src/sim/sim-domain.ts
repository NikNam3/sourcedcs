// The sim domain (DES-SSOT §6): `sim.time` from the sim clock, `sim.mission` from the mission tracker and
// `sim.weather` from the weather tracker (ADR 0186). Only the SOT writes them (from DCS), so no app is a sender: a POST
// is 403 before its body is looked at.

import { none, ok } from '../answer.ts';
import type { Domain, ItemDef } from '../domains/registry.ts';
import type { SimClock } from './clock.ts';
import type { MissionTracker } from './mission.ts';
import type { WeatherTracker } from './weather/weather-tracker.ts';

const NO_SENDERS: ReadonlySet<string> = new Set();

// Never reached while senders is empty; there only to complete the ItemDef.
const notSent = {
  senders: NO_SENDERS,
  validate: () => ({ ok: false as const, detail: 'no app sends this item' }),
  apply: () => Promise.reject(new Error('no app sends this item')),
};

export function createSimDomain({
  clock,
  tracker,
  weather,
}: {
  clock: Pick<SimClock, 'answer'>;
  tracker: Pick<MissionTracker, 'current' | 'startedWallAt'>;
  weather: Pick<WeatherTracker, 'answer'>;
}): Domain {
  const time: ItemDef = { ...notSent, read: () => Promise.resolve(clock.answer()) };
  const mission: ItemDef = {
    ...notSent,
    read() {
      const current = tracker.current();
      const startedWallAt = tracker.startedWallAt();
      if (current === null || startedWallAt === null) return Promise.resolve(none('NO_MISSION'));
      return Promise.resolve(ok(current, new Date(startedWallAt)));
    },
  };
  const weatherItem: ItemDef = { ...notSent, read: () => weather.answer() };
  return { name: 'sim', items: { time, mission, weather: weatherItem } };
}
