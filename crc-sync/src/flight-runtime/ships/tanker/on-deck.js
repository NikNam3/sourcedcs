'use strict';

// Which tankers are to stand on deck, and for which recovery each one is (docs/adr/0225). Pure.
//   deckPlan({ world, ship, crew, now }) -> { serve, put, remove, missing }
//     crew      her tankers now: [{ slot, track, aircraft, isUp, isAboard, lostFor(windowId) }], `lostFor` how many have gone down for it from this place
//     serve     [{ member, window }]    it is for this recovery from here on: a new one, or one whose own is over or needs it no more
//     put       [{ slot, window }]      it is to appear on deck: putMin before its launch
//     remove    [member]                it stands there and nobody needs it, or it has landed
//     missing   [{ window, why }]       a recovery gets fewer than BRIDGE planned: NO_LAUNCH, NONE_LEFT, or DCS's own reason
//   mayStart(world, ship, aircraft, lookups)   a catapult launches in its window, it is on the list and nobody holds it
// One that is lost in the air is not replaced for the same recovery; one that never left the deck is.

const { tankersDue } = require('../../../flight/ship/tankers.js');
const { openWindow, launchingCatapults } = require('../../../flight/ship/reads.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');

const PUT_MS = 30 * MINUTE_MS;
const windowOf = (member) => member.aircraft?.facts.tanker.values.window ?? null;

function deckPlan({ world, ship, crew, now }) {
  const due = tankersDue(world, ship);
  const plan = { serve: [], put: [], remove: [], missing: [] };
  const working = crew.filter(m => m.aircraft && !m.isAboard);
  const kept = new Set();
  const lacks = new Map();
  for (const { window } of due) {
    const its = working.filter(m => windowOf(m) === window.id).sort((a, b) => Number(b.isUp) - Number(a.isUp)); // one that flies stays before one that stands
    its.slice(0, window.tankers).forEach(m => kept.add(m));
    const coming = crew.filter(m => !working.includes(m) && m.slot.asked?.window === window.id).length;
    const lost = crew.reduce((n, m) => n + m.lostFor(window.id), 0);
    lacks.set(window.id, window.tankers - Math.min(its.length, window.tankers) - coming - lost);
  }
  const free = working.filter(m => !kept.has(m));
  const isUnknown = crew.some(m => m.track && !m.aircraft && !m.isUp && !m.isAboard && !m.slot.asked); // it stands there, its record comes this second
  const slots = isUnknown ? [] : crew.filter(m => !m.track && !m.aircraft && !m.slot.asked && m.slot.notBefore <= now.wall).map(m => m.slot);
  for (const { window, launch } of due) {
    for (let n = lacks.get(window.id); n > 0; n--) {
      const other = free.find(m => m.track && (m.isUp || launch !== null));
      if (other) { free.splice(free.indexOf(other), 1); plan.serve.push({ member: other, window: window.id }); }
      else if (launch === null) plan.missing.push({ window: window.id, why: 'NO_LAUNCH' });
      else if (launch.startAt - now.mission <= PUT_MS) {
        const slot = slots.shift();
        if (slot) plan.put.push({ slot, window: window.id });
        else plan.missing.push({ window: window.id, why: crew.find(m => !m.track && m.slot.why !== null)?.slot.why ?? 'NONE_LEFT' });
      }
    }
  }
  plan.remove = [...free.filter(m => m.track && !m.isUp), ...crew.filter(m => m.track && m.isAboard)];
  return plan;
}

function mayStart(world, ship, aircraft, lookups) {
  const { launch, tanker } = aircraft.facts;
  const its = tankersDue(world, ship).find(d => d.window.id === tanker.values.window)?.launch ?? null;
  return ['LISTED', 'UP_AND_READY'].includes(launch.state) && !launch.values.hold && its !== null && openWindow(world, ship)?.id === its.id
    && launchingCatapults(world, ship, lookups).length > 0;
}

module.exports = { deckPlan, mayStart };
