'use strict';

// Which tankers are to stand on deck, and for which recovery each one is (docs/adr/0225). Pure.
//   deckPlan({ world, ship, crew, spentFor, now, troubleOf }) -> { serve, put, remove, missing }
//     crew      her tankers now: [{ slot, track, aircraft, isUp, isAboard }]
//     spentFor(windowId)          how many have flown for it and are gone from the air: landed or lost
//     troubleOf(unit, launch)     why one that stands there cannot get to a catapult for that window, or null (flight/ship/deck/to-catapult.js)
//     serve     [{ member, window }]    it is for this recovery from here on: a new one, or one whose own is over or needs it no more
//     put       [{ slot, window, launch }]      it is to appear on deck: putMin before its launch
//     remove    [member]                it stands there and nobody needs it, a controller has dropped it, or it has landed
//     missing   [{ window, why }]       a recovery gets fewer than BRIDGE planned: NO_LAUNCH (also when one stands on deck: no window is left it could take off in),
//                                       NO_CATAPULT, NO_WAY, NONE_LEFT, or DCS's own reason
//   mayStart(world, ship, aircraft, lookups)   a catapult launches in its window, nothing stands in the area of the one it gets, it is on the list and nobody holds it
//   spotAnew(world, ship, aircraft, lookups)   PRIFLY opened another catapult than the one it gets from its spot, and there is a spot for that; null: it stays; undefined: not known yet
// One that has flown for a recovery is not replaced for it, landed or lost; one that never left the deck is. One on its way home is given to no other.

const { tankersDue } = require('../../../flight/ship/tankers.js');
const { openWindow, launchingCatapults } = require('../../../flight/ship/reads.js');
const { isCatapultClear, toMove } = require('../../../flight/ship/deck/to-catapult.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');

const PUT_MS = 30 * MINUTE_MS;
const STRANGER_MS = 20 * 1000; // so long its record may take to come
const windowOf = (member) => member.aircraft?.facts.tanker.values.window ?? null;

function deckPlan({ world, ship, crew, spentFor, now, troubleOf = () => null }) {
  const due = tankersDue(world, ship);
  const plan = { serve: [], put: [], remove: [], missing: [] };
  const working = crew.filter(m => m.aircraft && !m.isAboard);
  const kept = new Set();
  const lacks = new Map();
  for (const { window } of due) {
    const its = working.filter(m => windowOf(m) === window.id).sort((a, b) => Number(b.isUp) - Number(a.isUp)); // one that flies stays before one that stands
    its.slice(0, window.tankers).forEach(m => kept.add(m));
    const coming = crew.filter(m => !working.includes(m) && m.slot.asked?.window === window.id).length;
    lacks.set(window.id, window.tankers - Math.min(its.length, window.tankers) - coming - spentFor(window.id));
  }
  const free = working.filter(m => !kept.has(m));
  const canServe = (m, launch) => m.track && m.aircraft.facts.recovery.state !== 'COMMENCED' && (m.isUp || launch !== null);
  const strangers = crew.filter(m => m.track && !m.aircraft && !m.isUp && !m.isAboard && !m.slot.asked);
  const isNew = (m) => now.wall - (m.slot.strangerAt ?? now.wall) < STRANGER_MS;
  const slots = strangers.some(isNew) ? [] : crew.filter(m => !m.track && !m.aircraft && !m.slot.asked && m.slot.notBefore <= now.wall).map(m => m.slot);
  for (const { window, launch } of due) {
    for (let n = lacks.get(window.id); n > 0; n--) {
      const other = free.find(m => canServe(m, launch));
      if (other) { free.splice(free.indexOf(other), 1); plan.serve.push({ member: other, window: window.id }); }
      else if (launch === null) plan.missing.push({ window: window.id, why: 'NO_LAUNCH' });
      else if (launch.startAt - now.mission <= PUT_MS) {
        const slot = slots.shift();
        if (slot) plan.put.push({ slot, window: window.id, launch });
        else plan.missing.push({ window: window.id, why: crew.find(m => !m.track && m.slot.why !== null)?.slot.why ?? 'NONE_LEFT' });
      }
    }
  }
  for (const { window, launch } of due) {
    const stands = [...kept].find(m => windowOf(m) === window.id && m.track && !m.isUp), why = stands && (launch === null ? 'NO_LAUNCH' : stands.slot.startedAt === null ? troubleOf(stands.aircraft.unit, launch) : null);
    if (why && !plan.missing.some(m => m.window === window.id && m.why === why)) plan.missing.push({ window: window.id, why });
  }
  plan.remove = [...free.filter(m => m.track && !m.isUp), ...strangers.filter(m => !isNew(m)), ...crew.filter(m => m.track && m.isAboard)];
  return plan;
}

const itsLaunch = (world, ship, { facts }) => tankersDue(world, ship).find(d => d.window.id === facts.tanker.values.window)?.launch ?? null;
function isListed(world, ship, aircraft) {
  const { launch } = aircraft.facts, its = itsLaunch(world, ship, aircraft);
  return ['LISTED', 'UP_AND_READY'].includes(launch.state) && !launch.values.hold && its !== null && openWindow(world, ship)?.id === its.id;
}

const mayStart = (world, ship, aircraft, lookups) => isListed(world, ship, aircraft)
  && launchingCatapults(world, ship, lookups).length > 0 && isCatapultClear(world, ship, lookups, aircraft.unit);

const spotAnew = (world, ship, aircraft, lookups) => (isListed(world, ship, aircraft) ? toMove(world, ship, lookups, aircraft.unit, itsLaunch(world, ship, aircraft)) : null);

module.exports = { deckPlan, mayStart, spotAnew };
