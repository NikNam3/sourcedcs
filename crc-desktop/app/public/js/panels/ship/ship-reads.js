'use strict';

// Everything a ship's panel draws from, in one object; a panel reads nothing else. No rule here: what is not known stays null.
//   shipIds()           the ships of this session, in id order · isAtShip()  it works on one
//   shipNow(id) -> { id, now, facts, numbers, steering, tankers, picture, deckPlan, windows, running, catapults, aircraft, visitors } or null
//     now         mission time · facts, numbers, steering, tankers  of her place (crc-sync wire/ship-view.js)
//     picture     ship-store.js's; NO_PICTURE before the first frame
//     deckPlan    the places on her flight deck (facility-topology.js deckOfShip), or null
//     windows     the ones of the air plan that are not over, by their start; `label` L1, R1, B1 by event, else its id
//     running     the open or closing one, or null
//     catapults   [{ id, no, state }]
//     visitors    [{ the same, isVisitor }]   those of hand-over.js offersTo she has no record of yet: `id` is the flight's
//     aircraft    [{ …ship aircraft, flight, seen, remark, isMine, holder, tanking, offer }]   `flight` its record, `seen` the picture's jet, each null without
//                 one · `tag` its side number, or its callsign in short while nobody gave it one (PYTHON21: PY21), or null · `remark` what is noted on its strip · `holder` who has it, `isMine` when that is a Position of this session
//                 `offer`     hand-over.js offersTo: another controller gives it to this session, or null
//                 `tanking`   { state, tanker }   the flight it is to refuel from

import { flightHats, flightPlaces, flightRecord, relationsOf, shipAircraft, viewMarksAt } from '../flight/flight-store.js';
import { deckOfShip, facilityOfPosition, positionsOfShip } from '../efsp/facility-topology.js';
import { offersTo, tagOf } from './hand-over.js';
import { missionNow } from '../../mission-clock.js';
import { shipPicture } from './ship-store.js';

const byId = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });
const OVER = ['DONE', 'CANCELLED'];

export const NO_PICTURE = Object.freeze({ at: null, motion: null, wind: null, overDeck: null, ordered: null, intoWind: null, windows: {}, maxCrossKt: null, deckDeg: 0, sunsetAt: null, formation: null,
  weather: null, escorts: [], jets: [], cameBack: [], marshalDme: {}, toCheckIn: [], late: {}, rejoin: {}, gaps: [], area: null, diverts: [], proposed: { approachAt: {}, angels: {}, approach: {}, level: {}, next: {} }, canLaunch: [], deck: null });

export const shipIds = () => flightPlaces().filter(p => p.placeKind === 'ship').sort(byId).map(p => p.id);
/** Whether a Position of this session works on one of them; else they are seen from outside (crc-sync flight-runtime/wire/ship-view.js). */
export const isAtShip = () => shipIds().some(ship => positionsOfShip(ship).some(p => flightHats().includes(p)));
export const windowLabel = (w) => (w.event === null ? w.id : `${w.kind[0]}${w.event}`);
export const isRunning = (w) => w.openedAt !== null && !OVER.includes(w.state);
export const endOf = (w) => (w.openedAt ?? w.startAt) + w.minutes * 60_000;

const remarkOn = (flightId) => flightHats().map(hat => viewMarksAt(facilityOfPosition(hat), flightId)?.remarks).find(Boolean) ?? '';

function tankingOf(flightId) {
  const partyOf = (r, role) => r.parties.find(p => p.role === role)?.flightId;
  const relation = relationsOf(flightId).find(r => r.kind === 'tanking' && r.state !== 'ENDED' && partyOf(r, 'receiver') === flightId);
  return relation ? { state: relation.state, tanker: partyOf(relation, 'tanker') } : null;
}

function ofFlight(flightId) {
  const flight = flightId ? flightRecord(flightId) : null, holder = flight?.facts.control.values.holder ?? null;
  return { flight, holder, isMine: flightHats().includes(holder), remark: flight ? remarkOn(flightId) : '', tanking: flight ? tankingOf(flightId) : null };
}

function aircraftOf(a, seen, offers) {
  const its = ofFlight(a.flightId);
  return { ...a, ...its, tag: tagOf(a.side, its.flight), seen, offer: offers.find(o => o.id === a.flightId) ?? null };
}

const BLANK = Object.freeze({
  launch: { state: 'NONE', values: { event: null, order: null, catapult: null, hold: false, offAt: null } }, tanker: { state: 'NONE', values: {} },
  recovery: { state: 'NONE', values: { friendly: false, approachAt: null, approach: null, establishedAt: null, commencedAt: null, fuelLb: null, fuelAt: null, hookUp: false, again: false, zone: false, wavedOff: false,
    passes: { bolter: 0, waveOff: 0, touchAndGo: 0 } } },
});
const visitorOf = (offer) => ({ id: offer.id, isVisitor: true, side: null, type: offer.flight.aircraft?.type ?? null, mark: null, facts: BLANK, ...ofFlight(offer.id), tag: offer.tag, seen: null, offer });

export function shipNow(id) {
  const places = flightPlaces();
  const place = places.find(p => p.id === id && p.placeKind === 'ship');
  if (!place) return null;
  const picture = shipPicture(id) ?? NO_PICTURE;
  const offers = offersTo(id), mine = shipAircraft().filter(a => a.ship === id), known = new Set(mine.map(a => a.flightId));
  const seen = new Map(picture.jets.map(j => [j.id, j]));
  const windows = place.facts.airPlan.values.windows.filter(w => !OVER.includes(w.state)).map(w => ({ ...w, label: windowLabel(w) })).sort((a, b) => a.startAt - b.startAt);
  return {
    id, now: missionNow(), facts: place.facts, numbers: place.numbers, steering: place.steering ?? null, tankers: place.tankers ?? null, picture, deckPlan: deckOfShip(id),
    windows, running: windows.find(isRunning) ?? null,
    catapults: places.filter(p => p.placeKind === 'catapult' && p.values.ship === id).sort(byId).map((p, i) => ({ id: p.id, no: i + 1, state: p.facts.catapult.state })),
    aircraft: mine.map(a => aircraftOf(a, seen.get(a.id) ?? null, offers)),
    visitors: offers.filter(o => !known.has(o.id)).map(visitorOf),
  };
}
