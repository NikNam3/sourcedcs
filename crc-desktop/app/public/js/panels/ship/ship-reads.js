'use strict';

// Everything a ship's panel draws from, in one object; a panel reads nothing else. No rule here: what is not known stays null.
//   shipIds()           the ships of this session, in id order
//   shipNow(id) -> { id, now, facts, numbers, steering, tankers, picture, windows, running, catapults, aircraft } or null
//     now         mission time · facts, numbers, steering, tankers  of her place (crc-sync wire/ship-view.js)
//     picture     ship-store.js's; NO_PICTURE before the first frame
//     windows     the ones of the air plan that are not over, by their start; `label` L1, R1, B1 by event, else its id
//     running     the open or closing one, or null
//     catapults   [{ id, no, state }]
//     aircraft    [{ …ship aircraft, flight, seen }]   `flight` its record, `seen` the picture's jet, each null without one

import { flightPlaces, flightRecord, shipAircraft } from '../flight/flight-store.js';
import { missionNow } from '../../mission-clock.js';
import { shipPicture } from './ship-store.js';

const byId = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });
const OVER = ['DONE', 'CANCELLED'];

export const NO_PICTURE = Object.freeze({ at: null, motion: null, wind: null, overDeck: null, ordered: null, intoWind: null, windows: {}, maxCrossKt: null, deckDeg: 0, sunsetAt: null, formation: null,
  weather: null, escorts: [], jets: [], cameBack: [] });

export const shipIds = () => flightPlaces().filter(p => p.placeKind === 'ship').sort(byId).map(p => p.id);
export const windowLabel = (w) => (w.event === null ? w.id : `${w.kind[0]}${w.event}`);
export const isRunning = (w) => w.openedAt !== null && !OVER.includes(w.state);
export const endOf = (w) => (w.openedAt ?? w.startAt) + w.minutes * 60_000;

export function shipNow(id) {
  const places = flightPlaces();
  const place = places.find(p => p.id === id && p.placeKind === 'ship');
  if (!place) return null;
  const picture = shipPicture(id) ?? NO_PICTURE;
  const seen = new Map(picture.jets.map(j => [j.id, j]));
  const windows = place.facts.airPlan.values.windows.filter(w => !OVER.includes(w.state)).map(w => ({ ...w, label: windowLabel(w) })).sort((a, b) => a.startAt - b.startAt);
  return {
    id, now: missionNow(), facts: place.facts, numbers: place.numbers, steering: place.steering ?? null, tankers: place.tankers ?? null, picture,
    windows, running: windows.find(isRunning) ?? null,
    catapults: places.filter(p => p.placeKind === 'catapult' && p.values.ship === id).sort(byId).map((p, i) => ({ id: p.id, no: i + 1, state: p.facts.catapult.state })),
    aircraft: shipAircraft().filter(a => a.ship === id).map(a => ({ ...a, flight: a.flightId ? flightRecord(a.flightId) : null, seen: seen.get(a.id) ?? null })),
  };
}
