'use strict';

// Her deck lights in DCS as the Air Boss set them (the fact `deckLights`, docs/adr/0235), by DCS's own command for a ship's lighting. It is one of the
// mission's trigger commands, so it goes through DCS-gRPC's hook service and needs no SourceGround. Said once, and again when it was not taken, when
// she is another unit, and after a mission load.
//   tick()          the ticker `ships`
//   useEval(eval)   grpcClient's evalHook, once it is there

const { text } = require('../../traffic/dcs-lua.js');

const MODES = Object.freeze({ OFF: -2, AUTO: -1, NAV: 0, LAUNCH: 1, RECOVERY: 2 });
const AGAIN_MS = 10_000;

const idLua = (name) => `local u = Unit.getByName(${text(name)}) return net.lua2json({ ok = u ~= nil, id = u and tonumber(u:getID()) or nil })`;
const lightsLua = (id, mode) => `local _, ok = net.dostring_in('mission', ${text(`a_set_carrier_illumination_mode(${id}, ${mode}) return 'done'`)}) return net.lua2json({ ok = ok ~= false })`;

/** @param {{ directory: { shipIds() }, ships: { unitNameOf(ship) }, store: { world() }, trackStore: { clears }, orders: { ask }, wallClock: { now() }, log: { warn } }} d */
function createDeckLights({ directory, ships, store, trackStore, orders, wallClock, log }) {
  let evalHook = null, clears = trackStore.clears;
  const known = new Map(); // ship -> { name, unitId, told: the state DCS has, askedAt, isAsking }

  async function tell(k, state) {
    k.isAsking = true;
    try {
      const answer = await evalHook(lightsLua(k.unitId, MODES[state]));
      if (answer?.ok) k.told = state;
      else log.warn('the ship did not take her deck lights', { ship: k.name, state, why: answer?.why ?? null });
    } catch (e) {
      log.warn('the ship did not take her deck lights', { ship: k.name, state, why: e?.message ?? 'no answer' });
    } finally {
      k.isAsking = false;
    }
  }

  function tickOne(ship, name, now) {
    if (known.get(ship)?.name !== name) known.set(ship, { name, unitId: null, told: null, askedAt: -Infinity, wanted: null, isAsking: false });
    const k = known.get(ship), { state } = store.world().places[ship].facts.deckLights;
    if (k.isAsking || k.told === state || (k.wanted === state && now - k.askedAt < AGAIN_MS)) return;
    Object.assign(k, { askedAt: now, wanted: state });
    if (k.unitId !== null) tell(k, state);
    else orders.ask(`the unit id of ${ship}`, idLua(name), (ok, answer) => { if (ok && Number.isInteger(answer?.id)) Object.assign(k, { unitId: answer.id, wanted: null }); }, { isPatient: true });
  }

  return {
    tick() {
      if (trackStore.clears !== clears) { clears = trackStore.clears; known.clear(); } // DCS lights her by itself again in the next mission
      if (!evalHook) return;
      for (const ship of directory.shipIds()) { const name = ships.unitNameOf(ship); if (name !== null) tickOne(ship, name, wallClock.now()); }
    },
    useEval(fn) { evalHook = fn; },
  };
}

module.exports = { createDeckLights };
