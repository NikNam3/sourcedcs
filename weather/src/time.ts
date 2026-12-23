// The two clocks (design §4). A mission day runs from one restart hour to the next in real time and is named by its first
// date. The in-game clock has its sunset at about 00:00Z real, and runs whole hours away from real time, so both clocks
// show the same minutes: at 00:00Z real it reads the full hour nearest to the sunset of the real UTC date just over. The
// DCS machine works the same out by itself (tools/dcs-host/prepare-mission.ps1) from the package's `sunset` table.

import { sunTimes } from './sun.ts';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Where the clock's sunset is taken, and what theater this service plans for: Incirlik (LTAG), Syria. */
export const PLACE = { theater: 'Syria', lat: 37.002, lon: 35.426, elevationM: 73, utcOffsetHours: 3 } as const;

export const dateOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const dateMs = (date: string): number => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date: string, days: number): string => dateOf(dateMs(date) + days * DAY_MS);
export const daysBetween = (from: string, to: string): number => Math.round((dateMs(to) - dateMs(from)) / DAY_MS);

export const missionDate = (realMs: number, restartHourZ: number): string => dateOf(realMs - restartHourZ * HOUR_MS);
export const missionStart = (date: string, restartHourZ: number): number => dateMs(date) + restartHourZ * HOUR_MS;

export const sunOf = (date: string): { riseMs: number; setMs: number } => sunTimes(PLACE.lat, PLACE.lon, dateMs(date));

/** In-game Zulu minus real time, in whole hours, for a mission that starts on the real UTC date of `realMs`. */
export function plannedOffset(realMs: number): number {
  const date = dateOf(realMs);
  return Math.round((sunOf(date).setMs - (dateMs(date) + DAY_MS)) / HOUR_MS) * HOUR_MS;
}

/** The first instant at or after `from` when the clock reads `time` (HH:MM, Zulu). */
export function nextAt(time: string, from: number): number {
  const at = Date.parse(`${dateOf(from)}T${time}:00Z`);
  return at >= from ? at : at + DAY_MS;
}

/** The full hour nearest to the sunset of every day of a year, seconds after that day's 00:00Z, by MM-DD (29 February too). */
export function sunsets(): Record<string, number> {
  const from = dateMs('2028-01-01');
  return Object.fromEntries(
    Array.from({ length: 366 }, (_, i) => {
      const date = dateOf(from + i * DAY_MS);
      return [date.slice(5), (plannedOffset(dateMs(date)) + DAY_MS) / 1000];
    }),
  );
}
