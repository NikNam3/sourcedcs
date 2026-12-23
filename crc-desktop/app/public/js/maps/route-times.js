'use strict';

// The rest of a contact's route with the time over each fix at its present ground speed: for the list of the opened label's next fix, and
// on the map while that list is open. The next fix is crc-sync's (`ahead`), the places are route-line.js's.

import { haversineM, kinematics } from '../geo.js';
import { missionNow } from '../mission-clock.js';
import { routeText } from '../panels/flight/fact-text.js';
import { flightByTrack } from '../panels/flight/flight-store.js';
import { history, missionData, tracks } from '../picture.js';
import { publishedPoints } from '../published-points.js';
import { routePlaces } from '../route-line.js';

const MIN_SPEED_MS = 25; // slower, a time says nothing

/**
 * @param {{ name: string, lat: number, lon: number }[]} places the whole route @param {string|null} next the fix it meets next
 * @returns {{ name: string, lat: number, lon: number, time: string }[]} from `next` on, `time` as 1725 or ''; [] without a next fix
 */
export function routeTimes(places, next, { lat, lon, speedMs }, now) {
  const start = places.findIndex(p => p.name === next);
  if (start < 0) return [];
  let far = 0, from = { lat, lon };
  return places.slice(start).map(p => {
    far += haversineM(from.lat, from.lon, p.lat, p.lon);
    from = p;
    return { ...p, time: speedMs >= MIN_SPEED_MS ? new Date(Math.round((now + far / speedMs * 1000) / 60_000) * 60_000).toISOString().slice(11, 16).replace(':', '') : '' };
  });
}

export function routeAheadOf(trackId) {
  const t = tracks.get(String(trackId)), record = flightByTrack(String(trackId));
  if (!t || !record) return [];
  const places = routePlaces(routeText(record).split(' ').filter(Boolean), missionData, publishedPoints());
  return routeTimes(places, record.ahead?.fix ?? null, { lat: t.lat, lon: t.lon, speedMs: kinematics(history.get(String(trackId)) ?? []).speedMs }, missionNow());
}

export const timePoints = (ahead) => ahead.map(({ name, lat, lon, time }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { label: `${name} ${time}`.trim() } }));
