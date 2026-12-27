'use strict';

// The rest of a contact's route with the time over each fix at its present ground speed: for the list of the opened label's next fix, and
// on the map where the controller asked for it. The way is crc-sync's (`ahead.way`): the fixes left of what it was cleared, a direct off its
// route too, or the published approach, its arc as places without a name. A crc-sync that sends none: the next fix is its, the places are route-line.js's.

import { haversineM, kinematics, NM_M } from '../geo.js';
import { missionNow } from '../mission-clock.js';
import { routeText } from '../panels/flight/fact-text.js';
import { flightByTrack } from '../panels/flight/flight-store.js';
import { history, missionData, tracks } from '../picture.js';
import { publishedPoints } from '../published-points.js';
import { routePlaces } from '../route-line.js';

const MIN_SPEED_MS = 25; // slower, a time says nothing

/**
 * @param {{ name: string, lat: number, lon: number }[]} places the whole route @param {string|null} next the fix it meets next
 * @returns {{ name: string, lat: number, lon: number, nm: number, time: string }[]} from `next` on, `nm` to fly to it, `time` as 1725 or ''; [] without a next fix
 */
export function routeTimes(places, next, { lat, lon, speedMs }, now) {
  const start = places.findIndex(p => p.name === next);
  if (start < 0) return [];
  let far = 0, from = { lat, lon };
  return places.slice(start).map(p => {
    far += haversineM(from.lat, from.lon, p.lat, p.lon);
    from = p;
    return { ...p, nm: Math.round(far / NM_M), time: speedMs >= MIN_SPEED_MS ? new Date(Math.round((now + far / speedMs * 1000) / 60_000) * 60_000).toISOString().slice(11, 16).replace(':', '') : '' };
  });
}

export function routeAheadOf(trackId) {
  const t = tracks.get(String(trackId)), record = flightByTrack(String(trackId));
  if (!t || !record) return [];
  const way = record.ahead?.way;
  const places = way ?? routePlaces(routeText(record).split(' ').filter(Boolean), missionData, publishedPoints());
  return routeTimes(places, (way ? way[0]?.name : record.ahead?.fix) ?? null, { lat: t.lat, lon: t.lon, speedMs: kinematics(history.get(String(trackId)) ?? []).speedMs }, missionNow());
}

/** The way ahead as the map draws it, a place without a name (on an arc) in the line only: a line from the aircraft, and each fix with its time and the miles to it. Nothing without a fix ahead. */
export function routeFeatures(from, ahead, color) {
  if (!ahead.length) return [];
  const line = { type: 'Feature', geometry: { type: 'LineString', coordinates: [from, ...ahead].map(p => [p.lon, p.lat]) }, properties: { color } };
  return [line, ...ahead.filter(p => p.name !== null).map(({ name, lat, lon, time, nm }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { color, label: `${name}\n${`${time} ${nm}`.trim()}` } }))];
}
