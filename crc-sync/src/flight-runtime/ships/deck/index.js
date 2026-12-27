'use strict';

// Shows the ships' cold jets in DCS as their fact `deckJets` has them (docs/adr/0227), for those whose facility file says so (`deckPlan.orders`). Once a
// second, after the clock has worked the decks (flight/ship/deck-due.js):
//   - what stands in DCS is asked for first, and again every few minutes: after a restart nothing is put twice, and what somebody took away comes back
//   - then one change at a time, each some seconds after the last, what must go before what comes: a display object that appears makes DCS send the
//     ship anew to every player, and many a second make her jump (seen on 2026-12-26). Only the first of a mission go all at once
//   - an elevator that goes down or up is called by the server's mod, once; without the mod the jet is only gone, and there again
//   tick()    the ticker `ship-decks` · reset()  another mission
// Nothing is remembered but what DCS has: a refused or unanswered order is due again because DCS still lacks it.

const lua = require('./dcs-deck-lua.js');
const { TYPES } = require('../../../flight/ship/deck/types.js');

const SEC = 1000;
const BETWEEN_MS = 5 * SEC;
const LOOK_MS = 5 * 60 * SEC;
const RETRY_MS = 30 * SEC;
const SAME_M = 0.7, SAME_DEG = 3;
const PATIENT = { isPatient: true };

const prefixOf = (ship) => `CRCDECK-${ship}-`;
const turnBetween = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const isSame = (a, b) => Math.hypot(a.f - b.f, a.r - b.r) < SAME_M && turnBetween(a.h, b.h) < SAME_DEG;

/** @param {{ directory, store: { world() }, ships: { isFresh, unitNameOf }, trackStore: { clears }, orders: { canAsk, ask }, wallClock: { now() } }} d */
function createDecks({ directory, store, ships, trackStore, orders, wallClock }) {
  const decks = directory.shipIds().filter(ship => directory.deckPlanOf(ship)?.orders).map(ship => ({ ship, prefix: prefixOf(ship) }));
  const blank = () => ({ shown: null, lookedAt: -Infinity, nextAt: -Infinity, isOpen: false, lifts: {} });
  for (const d of decks) Object.assign(d, blank());
  let clears = trackStore.clears;

  function ask(d, what, text, done) {
    d.isOpen = true;
    const turn = d.turn = {}; // an answer of the mission before says nothing about this one
    const sent = orders.ask(`deck of ${d.ship}: ${what}`, text, (ok, answer) => {
      if (d.turn !== turn) return;
      d.isOpen = false;
      if (!ok) d.nextAt = wallClock.now() + RETRY_MS;
      done(ok, answer);
    }, PATIENT);
    if (!sent) d.isOpen = false;
    return sent;
  }

  function look(d, her) {
    ask(d, 'look', lua.lookLua({ ship: her, prefix: d.prefix }), (ok, answer) => {
      if (!ok) return;
      d.shown = new Map(Object.entries(answer?.jets ?? {}).map(([name, [f, r, h]]) => [name, { f, r, h }]));
      d.lookedAt = wallClock.now();
    });
  }

  /** What is to stand there, by name. */
  const wanted = (d, jets) => new Map(Object.entries(jets).filter(([, j]) => j.state === 'STANDING').map(([side, j]) => [`${d.prefix}${side}`, { ...j.at, side, shown: TYPES[j.type].shown }]));

  function work(d, her, want) {
    const gone = [...d.shown.keys()].filter(name => !want.has(name));
    const put = [...want].filter(([name, at]) => !d.shown.has(name) || !isSame(d.shown.get(name), at)).map(([name, at]) => ({ name, ...at }));
    if (!gone.length && !put.length) return false;
    const isFirst = d.shown.size === 0, now = isFirst ? { gone, put } : gone.length ? { gone: gone.slice(0, 2), put: [] } : { gone: [], put: put.slice(0, 1) };
    return ask(d, isFirst ? 'all' : [...now.gone, ...now.put.map(p => p.name)].join(' '), lua.workLua({ ship: her, ...now }), (ok) => {
      if (!ok) { d.lookedAt = -Infinity; return; } // part of it may be done
      for (const name of now.gone) d.shown.delete(name);
      for (const { name, f, r, h } of now.put) d.shown.set(name, { f, r, h });
      d.nextAt = wallClock.now() + BETWEEN_MS;
    });
  }

  /** An elevator that has begun to move since the last look is called, once; one already under way after a restart too, which does nothing again. */
  function callLift(d, her, lifts) {
    const no = Object.keys(lifts).find(n => ['GOING_DOWN', 'GOING_UP'].includes(lifts[n].state) && d.lifts[n] !== lifts[n].since);
    if (no === undefined) return false;
    const { state, since } = lifts[no];
    d.lifts[no] = since;
    return ask(d, `elevator ${no}`, lua.liftLua({ ship: her, no, isDown: state === 'GOING_DOWN' }), (ok) => { if (!ok) d.nextAt = -Infinity; });
  }

  function tickOne(d) {
    const her = ships.unitNameOf(d.ship), now = wallClock.now(), { jets, lifts } = store.world().places[d.ship].facts.deckJets.values;
    if (d.isOpen || her === null || !ships.isFresh(d.ship) || Object.keys(jets).length === 0 || !orders.canAsk(PATIENT)) return;
    if (d.shown === null || now - d.lookedAt >= LOOK_MS) { if (now >= d.nextAt) look(d, her); return; }
    if (callLift(d, her, lifts)) return;
    if (now >= d.nextAt) work(d, her, wanted(d, jets));
  }

  const reset = () => { for (const d of decks) Object.assign(d, blank(), { turn: null }); };
  return {
    tick() {
      if (trackStore.clears !== clears) { clears = trackStore.clears; reset(); } // DCS is there anew
      decks.forEach(tickOne);
    },
    reset,
  };
}

module.exports = { createDecks };
