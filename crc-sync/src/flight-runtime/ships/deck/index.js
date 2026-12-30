'use strict';

// Shows the ships' cold jets in DCS as their fact `deckJets` has them (docs/adr/0227), for those whose facility file says so (`deckPlan.orders`). Once a
// second, after the clock has worked the decks (flight/ship/deck-due.js):
//   - what stands in DCS is asked for first, and again every few minutes: after a restart nothing is put twice, and what somebody took away comes back
//   - then one change at a time, each some seconds after the last, what must go before what comes: a display object that appears makes DCS send the
//     ship anew to every player, and many a second make her jump (seen on 2026-12-26). Only the first of a mission go all at once
//   - an elevator that goes down or up is called by the server's mod; without the mod the jet is only gone, and there again. `liftIs` is what DCS has:
//     one that was called down, or may have been, is called up until DCS says yes: a hole would stay where players appear
//   - an object DCS refuses is asked for again later and later, and keeps no other one waiting
//   - a jet that is an aircraft of the mission is no display object: it rolls (rolling.js, docs/adr/0229). It is woken here, a few at a time
//   tick()    the ticker `ship-decks` · reset()  another mission · useHook(hook)  src/ground/hook.js, once it is there · towedOf(ship), lostOf(ship)  rolling.js's
//   takesUnit(unit)   a unit of DCS's stream is one of these jets: no track, and no pilot's
// Nothing is remembered but what DCS has: a refused or unanswered order is due again because DCS still lacks it.

const { viewOf } = require('../../../flight/ship/deck/crew/state.js');
const lua = require('./dcs-deck-lua.js');
const { createRolling } = require('./rolling.js');
const { TYPES, typeOf } = require('../../../flight/ship/deck/types.js');

const SEC = 1000;
const BETWEEN_MS = 5 * SEC;
const LOOK_MS = 5 * 60 * SEC, SOON_MS = 20 * SEC, UNSETTLED_MS = 5 * SEC; // sooner while jets of the mission are still to come, soonest while they do
const RETRY_MS = 30 * SEC, LIFT_RETRY_MS = 5 * SEC, LONGEST_MS = 30 * 60 * SEC;
const SAME_M = 0.7, SAME_DEG = 3;
const PATIENT = { isPatient: true };

const prefixOf = (ship) => `CRCDECK-${ship}-`;
const turnBetween = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const isSame = (a, b) => Math.hypot(a.f - b.f, a.r - b.r) < SAME_M && turnBetween(a.h, b.h) < SAME_DEG;

/** @param {{ directory, store: { world() }, ships: { isFresh, unitNameOf }, trackStore: { clears }, orders: { canAsk, ask }, clock: { now() }, wallClock: { now() }, helicoptersOn?(ship): object[] }} d `helicoptersOn` rescue/index.js's: tows wait for it too */
function createDecks({ directory, store, ships, trackStore, orders, clock, wallClock, helicoptersOn = () => [] }) {
  const rolling = createRolling({ clock, wallClock });
  const decks = directory.shipIds().filter(ship => directory.deckPlanOf(ship)?.orders).map(ship => ({ ship, prefix: prefixOf(ship), plan: directory.deckPlanOf(ship).plan, airWing: directory.deckPlanOf(ship).airWing, teams: directory.deckPlanOf(ship).teams ?? null }));
  const blank = () => ({ shown: null, lookedAt: -Infinity, nextAt: -Infinity, isOpen: false, liftIs: {}, liftAt: -Infinity, refused: new Map(), isOneByOne: false, rolling: null, isMoreToCome: false });
  for (const d of decks) Object.assign(d, blank());
  let clears = trackStore.clears;

  function ask(d, what, text, done) {
    d.isOpen = true;
    const turn = d.turn = {}; // an answer of the mission before says nothing about this one
    const sent = orders.ask(`deck of ${d.ship}: ${what}`, text, (ok, answer) => {
      if (d.turn !== turn) return;
      d.isOpen = false;
      done(ok, answer);
    }, PATIENT);
    if (!sent) d.isOpen = false;
    return sent;
  }

  function look(d, her) {
    ask(d, 'look', lua.lookLua({ ship: her, prefix: d.prefix }), (ok, answer) => {
      if (!ok) { d.nextAt = wallClock.now() + RETRY_MS; return; }
      d.shown = new Map(Object.entries(answer?.jets ?? {}).map(([name, [f, r, h]]) => [name, { f, r, h }]));
      rolling.sees(d, answer);
      d.isMoreToCome = answer?.isMoreToCome === true;
      d.lookedAt = wallClock.now();
    });
  }

  /** What is to stand there, by name. */
  const wanted = (d, jets) => new Map(Object.entries(jets).filter(([side, j]) => j.state === 'STANDING' && !rolling.isRolling(d, side)).map(([side, j]) => [`${d.prefix}${side}`, { ...j.at, side, shown: TYPES[j.type].shown, category: TYPES[j.type].category }]));

  function work(d, her, want) {
    const gone = [...d.shown.keys()].filter(name => !want.has(name));
    const put = [...want].filter(([name, at]) => (!d.shown.has(name) || !isSame(d.shown.get(name), at)) && wallClock.now() >= (d.refused.get(name)?.until ?? -Infinity)).map(([name, at]) => ({ name, ...at }));
    if (!gone.length && !put.length) return false;
    const isFirst = d.shown.size === 0 && !d.isOneByOne, now = isFirst ? { gone, put } : gone.length ? { gone: gone.slice(0, 2), put: [] } : { gone: [], put: put.slice(0, 1) };
    return ask(d, isFirst ? 'all' : [...now.gone, ...now.put.map(p => p.name)].join(' '), lua.workLua({ ship: her, ...now }), (ok, answer) => {
      if (!ok) { failed(d, now.put, answer); return; }
      for (const { name } of now.put) d.refused.delete(name);
      for (const name of now.gone) d.shown.delete(name);
      for (const { name, f, r, h } of now.put) d.shown.set(name, { f, r, h });
      d.nextAt = wallClock.now() + BETWEEN_MS;
    });
  }

  /** Part of it may be done: it is looked at again. DCS said no to one object: that one waits. */
  function failed(d, put, answer) {
    d.lookedAt = -Infinity;
    d.nextAt = wallClock.now() + (put.length === 1 && answer ? BETWEEN_MS : RETRY_MS);
    d.isOneByOne = true;
    if (put.length !== 1 || !answer || answer.why === 'NO_SHIP') return;
    const times = (d.refused.get(put[0].name)?.times ?? 0) + 1;
    d.refused.set(put[0].name, { times, until: wallClock.now() + Math.min(LONGEST_MS, RETRY_MS * 2 ** times) });
  }

  /** They come as DCS has room, and are told to start. */
  function wake(d, her) {
    const sides = rolling.asleep(d);
    return sides.length > 0 && ask(d, `start ${sides.join(' ')}`, lua.startLua({ ship: her, prefix: d.prefix, sides }), (ok) => { if (ok) rolling.woke(d, sides); else d.lookedAt = -Infinity; });
  }

  /** An elevator that is not where it should be is called. After a restart (undefined) only those under way: that does nothing again. */
  function callLift(d, her, lifts) {
    const isToBeDown = (n) => ['GOING_DOWN', 'AT_HANGAR'].includes(lifts[n].state);
    const no = Object.keys(lifts).find(n => (d.liftIs[n] === undefined ? lifts[n].state !== 'AT_DECK' : d.liftIs[n] !== (isToBeDown(n) ? 'DOWN' : 'UP')));
    if (no === undefined) return false;
    const isDown = isToBeDown(no);
    return ask(d, `elevator ${no}`, lua.liftLua({ ship: her, no, isDown }), (ok, answer) => {
      d.liftIs[no] = ok || answer?.why === 'NO_MOD' ? (isDown ? 'DOWN' : 'UP') : 'UNKNOWN';
      if (!ok) d.liftAt = wallClock.now() + LIFT_RETRY_MS;
    });
  }

  const lookAgainMs = (d) => (rolling.isSettled(d) ? (d.isMoreToCome ? SOON_MS : LOOK_MS) : UNSETTLED_MS);

  function tickOne(d) {
    const her = ships.unitNameOf(d.ship), now = wallClock.now(), { facts } = store.world().places[d.ship], { jets, lifts } = facts.deckJets.values, teams = d.teams ? viewOf(facts.deckTeams.values, jets) : null;
    const manned = [...ships.jetsOf(d.ship).filter(j => j.phase === 'DECK').map(j => ({ unit: j.unit, type: j.type, f: j.place.aheadM, r: j.place.rightM, h: j.h ?? 0 })), ...helicoptersOn(d.ship)];
    if (her !== null && ships.isFresh(d.ship)) rolling.work(d, { jets, lifts, teams }, manned.map(u => ({ ...u, type: typeOf(u.type) })));
    if (d.isOpen || her === null || !ships.isFresh(d.ship) || Object.keys(jets).length === 0 || !orders.canAsk(PATIENT)) return;
    if (d.shown === null || rolling.isStale(d) || now - d.lookedAt >= lookAgainMs(d)) { if (now >= d.nextAt) look(d, her); return; }
    if (wake(d, her)) return;
    if (now >= d.liftAt && callLift(d, her, lifts)) return;
    if (now >= d.nextAt) work(d, her, wanted(d, jets));
  }

  const reset = () => { for (const d of decks) Object.assign(d, blank(), { turn: null }); };
  return {
    tick() {
      if (trackStore.clears !== clears) { clears = trackStore.clears; reset(); } // DCS is there anew
      decks.forEach(tickOne);
    },
    reset,
    useHook: rolling.use,
    takesUnit: ({ name }) => decks.some(d => name?.startsWith(d.prefix)),
    lostOf: (ship) => { const d = decks.find(x => x.ship === ship); return d ? rolling.lostOf(d) : []; },
    towedOf(ship) { const d = decks.find(x => x.ship === ship); return d ? rolling.towedOf(d, store.world().places[ship]?.facts.deckJets.values.jets ?? {}) : {}; },
  };
}

module.exports = { createDecks };
