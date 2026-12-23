// What the DCS machine needs to start a mission at any time by itself (design §7): each planned day's weather table and
// fog, the open request's, and the sunset of every day of the year for the clock. It never expires.

import { missionTable } from './mission-table.ts';
import { missionDate, PLACE, sunsets } from './time.ts';
import type { Day, Plan } from './types.ts';

const SUNSETS = sunsets();
const seconds = (ms: number): number => Math.round(ms / 1000);

const missionOf = ({ date, weather }: Day) => ({
  date,
  table: missionTable(weather),
  fog: (weather.fog?.keys ?? []).map(({ atZuluMs, visibilityM, thicknessM }) => ({
    zuluS: seconds(atZuluMs),
    visibilityM,
    thicknessM,
  })),
});

const anchorOf = ({ anchor }: Day) =>
  anchor === null ? null : { realS: seconds(anchor.realMs), zuluS: seconds(anchor.zuluMs) };

export function makePackage(plan: Plan, nowMs: number) {
  const { restartHourZ, days, next } = plan;
  const today = missionDate(nowMs, restartHourZ);
  return {
    version: 1,
    theater: PLACE.theater,
    restartHourZ,
    utcOffsetHours: PLACE.utcOffsetHours,
    sunset: SUNSETS,
    days: days
      .filter((day) => day.date >= today)
      .map((day) => ({
        ...missionOf(day),
        requestId: day.requestId,
        anchor: anchorOf(day),
      })),
    request:
      next?.requestId == null
        ? null
        : { ...missionOf(next), id: next.requestId, startZuluS: anchorOf(next)?.zuluS ?? null },
  };
}
