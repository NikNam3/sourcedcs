'use strict';

// Who is on a tanker's hose (docs/adr/0225). DCS tells when refuelling begins and ends, and names only the receiver: the tanker is the nearest of ours. A
// jet hooks up also when nobody sent it, or without a flight record: then nothing can be written down, but the tanker still gets no order.
//   refuel({ unit, isOn })     DCS's event, from grpc-client.js; it is looked at in the next tick
//   tick({ members, tracks, world, now })     members: [{ slot, track, aircraft }] of those in the air
//   isBusy(member, tracks, world)     somebody is on its hose, or so near that it is about to be: no order now
// An end DCS never told is seen by the distance. What it gave is its fuel before and after, less what it burnt; null when that is not known.

const { haversineM } = require('../../../geo.js');
const { openTankings } = require('../../../flight/ship/tankers.js');
const { TANKER } = require('../../../ship/tanker/tuning.js');
const { unitOf, flightIdOf } = require('./slots.js');

const SEC = 1000;
const M_PER_NM = 1852;
const NEAR_NM = 0.5;       // so near a tanker the one it hooks up to is that one
const ABOUT_NM = 0.15;     // so near it is about to
const APART_NM = 1;
const APART_MS = 10 * SEC;
const READ_MS = 15 * SEC;  // so long the fuel after it is waited for
const HOUR_MS = 3600 * SEC;

const nm = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;
const receiverOf = (r) => r.parties.find(p => p.role === 'receiver').flightId;

/** @param {{ sender: { send(input) }, store: { world() } }} d */
function createHose({ sender, store }) {
  const events = [];
  const ended = new Map();  // relation id -> { slot, at, entry }: over, its fuel not read yet
  const apart = new Map();  // relation id -> since when the jet is nowhere near

  const its = (world, aircraft) => (aircraft?.flightId ? openTankings(world, aircraft.flightId).filter(r => receiverOf(r) !== aircraft.flightId) : []);
  const tell = (subjectId, kind, args, relationId) => sender.send({ source: 'world', subjectId, relation: 'tanking', kind, args, ...(relationId ? { relationId } : {}) });
  const burnt = (ms) => TANKER.burnLbPerH * ms / HOUR_MS;

  function begin({ slot, aircraft }, unit) {
    const world = store.world();
    const flightId = flightIdOf(world, unit);
    if (!flightId || !aircraft?.flightId || flightId === aircraft.flightId) return;
    const isHis = (r) => receiverOf(r) === flightId;
    if (!its(world, aircraft).some(isHis)) tell(flightId, 'send', { tanker: aircraft.flightId });
    const relation = its(store.world(), aircraft).find(isHis);
    if (relation && relation.state !== 'RECEIVING') tell(flightId, 'contact', {}, relation.id);
    else if (relation) ended.delete(relation.id);
    slot.fuelAskedAt = -Infinity;
  }

  function end({ slot, aircraft }, unit, now) {
    const entry = slot.hose.get(unit) ?? null;
    slot.hose.delete(unit);
    const world = store.world();
    const flightId = flightIdOf(world, unit);
    const relation = flightId && its(world, aircraft).find(r => receiverOf(r) === flightId && r.state === 'RECEIVING');
    if (relation) ended.set(relation.id, { slot, at: now, entry });
    slot.fuelAskedAt = -Infinity;
  }

  function take({ unit, isOn }, { members, tracks, now }) {
    const jet = tracks.find(t => Number(t.id) === unit);
    const on = members.find(m => m.slot.hose.has(unit));
    if (!isOn) {
      const from = on ?? members.find(m => its(store.world(), m.aircraft).some(r => r.state === 'RECEIVING' && r.parties.some(p => p.flightId === flightIdOf(store.world(), unit))));
      if (from) end(from, unit, now);
      return;
    }
    const nearest = jet && members.map(m => ({ m, nm: nm(m.track, jet) })).sort((a, b) => a.nm - b.nm)[0];
    if (!nearest || nearest.nm > NEAR_NM) return; // somebody else's tanker
    const { slot } = nearest.m;
    slot.hose.set(unit, { at: now, beforeLb: slot.fuel ? slot.fuel.lb - burnt(now - slot.fuel.at) : null });
    begin(nearest.m, unit);
  }

  /** Those DCS never said are off: gone, or far from it for a while. */
  function partings({ members, tracks, world, now }) {
    const jetOf = (unit) => tracks.find(t => Number(t.id) === unit) ?? null;
    const isApart = (key, track, jet) => {
      if (jet && nm(track, jet) <= APART_NM) { apart.delete(key); return false; }
      if (!apart.has(key)) apart.set(key, now);
      return now - apart.get(key) >= APART_MS;
    };
    for (const m of members) {
      for (const unit of [...m.slot.hose.keys()]) if (isApart(`${m.slot.name} ${unit}`, m.track, jetOf(unit))) end(m, unit, now);
      for (const r of its(world, m.aircraft).filter(x => x.state === 'RECEIVING' && !ended.has(x.id))) {
        const unit = unitOf(world, receiverOf(r));
        if (isApart(r.id, m.track, unit === null ? null : jetOf(unit))) ended.set(r.id, { slot: m.slot, at: now, entry: m.slot.hose.get(unit) ?? null });
      }
    }
  }

  function settle(now) {
    for (const [id, { slot, at, entry }] of ended) {
      const relation = store.world().relations[id];
      const isRead = slot.fuel !== null && slot.fuel.at >= at; // it is asked for after this second's events
      if (relation?.state === 'RECEIVING' && !isRead && now - at < READ_MS) continue;
      ended.delete(id);
      apart.delete(id);
      if (relation?.state !== 'RECEIVING') continue;
      const gave = isRead && entry && entry.beforeLb !== null ? entry.beforeLb - burnt(slot.fuel.at - entry.at) - slot.fuel.lb : null;
      tell(receiverOf(relation), 'off', { gaveLb: gave === null ? null : Math.max(0, Math.round(gave / 100) * 100) }, id);
    }
  }

  return {
    refuel: (event) => { events.push(event); },
    tick(s) {
      for (const event of events.splice(0)) take(event, s);
      partings({ ...s, world: store.world() });
      settle(s.now);
    },
    isBusy({ slot, track, aircraft }, tracks, world) {
      if (slot.hose.size > 0) return true;
      return its(world, aircraft).some((r) => {
        if (r.state === 'RECEIVING') return true;
        const unit = unitOf(world, receiverOf(r));
        const jet = unit === null ? null : tracks.find(t => Number(t.id) === unit);
        return Boolean(jet) && nm(track, jet) <= ABOUT_NM;
      });
    },
    clear() { events.length = 0; ended.clear(); apart.clear(); },
  };
}

module.exports = { createHose };
