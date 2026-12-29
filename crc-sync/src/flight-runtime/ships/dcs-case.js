'use strict';

// The recovery Case DCS's own pilots fly at a ship (docs/adr/0225): DCS works it out from its weather and its night and takes none from us, so PRIFLY is shown
// where they fly another one than was set. Nothing is decided here, and pilots who are people fly what they are told.
//   tick()        the ticker `ships`: once a minute
//   of(ship, set) the Case they fly while `set` is the recovery's, or null: not known, or the same. Where DCS has Case I and another one is set, crc-sync brings
//                 them in as in Case III and DCS flies the pattern, which is Case II
//   useHook(hook) src/ground/hook.js, once it is there; without it nothing is known

const { text } = require('../../traffic/dcs-lua.js');

const ASK_MS = 60_000;
const STALE_MS = 3 * ASK_MS;

const idLua = (name) => `local u = Unit.getByName(${text(name)}) return net.lua2json({ ok = u ~= nil, id = u and u.id_ or nil })`;

/** @param {{ directory: { shipIds() }, ships: { unitNameOf(ship) }, trackStore: { clears }, orders: { ask }, wallClock: { now() } }} d */
function createDcsCase({ directory, ships, trackStore, orders, wallClock }) {
  let hook = null, clears = trackStore.clears;
  const known = new Map(); // ship -> { name, objectId, dcsCase, saidAt, askedAt }

  function ask(ship, name, now) {
    const her = known.get(ship);
    if (her?.name !== name) known.set(ship, { name, objectId: null, dcsCase: null, saidAt: -Infinity, askedAt: -Infinity });
    const k = known.get(ship);
    if (now - k.askedAt < ASK_MS) return;
    k.askedAt = now;
    if (k.objectId !== null) hook.askCase(k.objectId, (is) => { Object.assign(k, { dcsCase: is, saidAt: wallClock.now() }); });
    else orders.ask(`the object id of ${ship}`, idLua(name), (ok, answer) => { if (ok && Number.isInteger(answer?.id)) Object.assign(k, { objectId: answer.id, askedAt: -Infinity }); }, { isPatient: true });
  }

  return {
    tick() {
      if (trackStore.clears !== clears) { clears = trackStore.clears; known.clear(); } // DCS gives other ids in another mission
      if (!hook?.canSetApproach()) return;
      for (const ship of directory.shipIds()) { const name = ships.unitNameOf(ship); if (name !== null) ask(ship, name, wallClock.now()); }
    },
    of(ship, set) {
      const k = known.get(ship);
      if (!k || k.dcsCase === null || wallClock.now() - k.saidAt > STALE_MS) return null;
      const flown = k.dcsCase === 1 && set !== 1 ? 2 : k.dcsCase;
      return flown === set ? null : flown;
    },
    useHook(groundHook) { hook = groundHook; },
  };
}

module.exports = { createDcsCase };
