'use strict';

// What FLIGHT DECK shows. Pure; what is worked out of the deck comes from the server (crc-sync flight/ship/deck-view.js, `look.picture.deck`).
//   A jet here: { key, side, type, at: { f, r, h }|null, isCold, … }     key `c:<side>` one of the wing that nobody sits in, `a:<ship aircraft>` a pilot's
//   jetsOn(look)        every jet on deck, cold ones as they stand or are towed
//   hangarOf(look)      those below · pickedOf(look, key)   the one picked, on deck, below or on the list; null when it is gone
//   comingOf(look)      the window that runs or comes next · launchOf(look)   the one the launch list is for
//   launchLines(look)   its jets in their order, those that are off first: { a, no, spot, catapult, isGiven, state, isOff, isAmiss }
//   towsOf(look)        { count, minutes } still to be towed · respotBy(look)   the latest moment to begin the respot for what comes, or null: it is set
//   nameOf(look, name)   whom the server means · standsOn(look, a)   the catapult it stands on, or null · isInArea(look, j)   it stands in the landing area
//   spotAt(look, at)    the spot's name it stands on, or ''
//   snapped(look, at, from)   the nearest place when it is near, as the server will put it; the one it is taken from only when it was hardly moved
//   liftsOf(look)       [{ no, state, sides }] the elevators that are not at the deck, and whom they carry or fetch
//   stuckOf(look)       [{ side, by: [name] }] the tows for which there is no way

import { LANDS, startOf } from '../airplan/airplan-model.js';
import { shortType } from '../values.js';

const MINUTE_MS = 60_000;
const LAUNCHES = ['LAUNCH', 'BOTH'];
const PILOTS_BEFORE_MS = 28 * MINUTE_MS; // so long before a launch its pilots appear
const ON_SPOT_M = 3, SNAP_M = 8, HERE_M = 2, ON_DECK = ['STANDING', 'TOWED'];
const GOES_OFF = ['LISTED', 'UP_AND_READY'];

const apart = (a, b) => Math.hypot(a.f - b.f, a.r - b.r);
const placed = ([f, r, h]) => ({ f, r, h });
/** A name of the server's: a side number, or the id of a pilot's aircraft that has none yet. */
export function nameOf(look, name) {
  const a = look.aircraft.find(x => x.id === name);
  return a ? a.tag ?? shortType(a.type) : name;
}
const isNamed = (a, name) => name !== null && (name === a.id || name === a.side);
const jetsIn = (look) => look.facts.deckJets.values.jets;
const cold = (side, j) => ({ ...j, key: `c:${side}`, side, isCold: true });
const manned = (look, a) => {
  const u = look.picture.deck?.units.find(x => x.id === a.id) ?? null;
  return { key: `a:${a.id}`, id: a.id, side: a.tag ?? '', type: u?.type ?? shortType(a.type), at: u && { f: u.f, r: u.r, h: u.h }, isCold: false, a };
};

export function jetsOn(look) {
  const strangers = (look.picture.deck?.units ?? []).filter(u => u.id === null || !look.aircraft.some(a => a.id === u.id)); // no record of it yet
  return [...Object.entries(jetsIn(look)).filter(([, j]) => ON_DECK.includes(j.state)).map(([side, j]) => cold(side, { ...j, at: look.picture.deck?.moving?.[side] ?? j.at })),
    ...look.aircraft.map(a => manned(look, a)).filter(j => j.at !== null), ...strangers.map(u => ({ key: '', side: '', type: u.type, at: u, isCold: false, a: null }))];
}
export const hangarOf = (look) => Object.entries(jetsIn(look)).filter(([, j]) => j.state === 'HANGAR').map(([side, j]) => cold(side, j));

export function pickedOf(look, key) {
  if (!key) return null;
  const id = key.slice(2), a = look.aircraft.find(x => x.id === id);
  if (key.startsWith('a:')) return a && (GOES_OFF.includes(a.facts.launch.state) || look.picture.deck?.units.some(u => u.id === id)) ? manned(look, a) : null;
  const j = jetsIn(look)[id];
  return j && !['OUT', 'LOST'].includes(j.state) ? cold(id, j) : null;
}

export const comingOf = (look) => look.running ?? look.windows[0] ?? null;
export const launchOf = (look) => look.windows.find(w => LAUNCHES.includes(w.kind)) ?? null;
export const isSoon = (look, w, minutes = 15) => w !== null && startOf(look, w) - look.now < minutes * MINUTE_MS;
export const lands = (w) => w !== null && LANDS.includes(w.kind);

export function spotAt(look, at) {
  const { spots = {} } = look.deckPlan ?? {};
  return at ? Object.keys(spots).find(n => apart(placed(spots[n]), at) < ON_SPOT_M) ?? '' : '';
}
export const liftsOf = (look) => Object.entries(look.facts.deckJets.values.lifts).filter(([, l]) => l.state !== 'AT_DECK')
  .map(([no, { state }]) => ({ no: Number(no), state, sides: Object.entries(jetsIn(look)).filter(([, j]) => j.lift === no).map(([side]) => side) }));
export const stuckOf = (look) => Object.entries(look.picture.deck?.noWay ?? {}).map(([side, by]) => ({ side, by: by.map(name => nameOf(look, name)) }));
export function snapped(look, at, from) {
  const isHere = apart(at, from) < HERE_M && Math.abs((at.h - from.h + 540) % 360 - 180) < 1;
  const near = Object.values(look.deckPlan?.places ?? {}).map(placed).filter(p => isHere || apart(p, from) >= 1).sort((a, b) => apart(a, at) - apart(b, at))[0];
  return near && apart(near, at) < SNAP_M ? near : at;
}

export const standsOn = (look, a) => { const { catapults = {} } = look.picture.deck ?? {}; return Object.keys(catapults).find(no => isNamed(a, catapults[no].by)) ?? null; };
const numberOf = (look, id) => look.catapults.find(c => c.id === id)?.no ?? null;
export const catapultOf = (look, a) => a.facts.launch.values.catapult ?? look.picture.deck?.proposed[a.id] ?? null;

function stateOf(look, a, isUp) {
  const { state, values: { hold, told, byHand } } = a.facts.launch;
  if (hold) return 'HOLD';
  if (byHand === 'DOWN') return 'DOWN';
  if (!isUp) return '';
  if (standsOn(look, a)) return 'ON CAT';
  return told ? 'TAXI' : state === 'UP_AND_READY' ? 'READY' : 'PARKED';
}

export function launchLines(look) {
  const w = launchOf(look), of = (a) => a.facts.launch.values;
  if (!w) return [];
  const isIts = (a) => (of(a).event ?? w.event) === w.event;
  const off = look.aircraft.filter(a => of(a).offAt !== null && w.openedAt !== null && of(a).offAt >= w.openedAt).sort((a, b) => of(a).offAt - of(b).offAt);
  const on = look.aircraft.filter(a => GOES_OFF.includes(a.facts.launch.state) && isIts(a)).sort((a, b) => (of(a).order ?? 100) - (of(b).order ?? 100) || String(a.tag).localeCompare(String(b.tag)));
  return [...off, ...on].map((a, i) => {
    const isOff = off.includes(a), { at } = manned(look, a), catapult = isOff ? null : numberOf(look, catapultOf(look, a)), blocked = look.picture.deck?.catapults[catapult]?.blocked ?? [];
    return { a, no: i + 1, type: manned(look, a).type, spot: spotAt(look, at), catapult, isGiven: of(a).catapult !== null, state: isOff ? null : stateOf(look, a, at !== null), offAt: of(a).offAt, isOff, isAmiss: !isOff && blocked.length > 0 };
  });
}

/** The order numbers that put this one a place earlier or later: [{ id, order }], those that change. */
export function swapped(look, id, by) {
  const ids = launchLines(look).filter(l => !l.isOff).map(l => l.a), i = ids.findIndex(a => a.id === id), other = ids[i + by];
  if (i < 0 || !other) return [];
  [ids[i], ids[i + by]] = [other, ids[i]];
  return ids.map((a, n) => ({ id: a.id, order: n + 1, was: a.facts.launch.values.order })).filter(x => x.order !== x.was);
}

export function towsOf(look) {
  const jets = Object.values(jetsIn(look));
  return { count: jets.filter(j => j.queue !== null || j.state === 'TOWED').length, minutes: look.picture.deck?.minutesLeft ?? 0 };
}

export function respotBy(look) {
  const { wants = null, minutes = {} } = look.picture.deck ?? {}, w = comingOf(look);
  if (wants === null || wants === look.facts.deckJets.values.setFor || w === null || w.openedAt !== null || !Number.isFinite(minutes[wants])) return null; // not worked out yet
  return { wants, minutes: minutes[wants], at: startOf(look, w) - (wants === 'LAUNCH' ? PILOTS_BEFORE_MS : 0) - minutes[wants] * MINUTE_MS };
}

export const isInArea = (look, j) => (look.picture.deck?.area ?? []).some(name => (j.isCold ? name === j.side : j.a && isNamed(j.a, name)));
