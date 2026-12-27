'use strict';

// The hook in DCS (tools/dcs-ground) as far as the jets on a ship go, for src/ground/hook.js: it rolls them over their ways at their speed, a step a second.
//   const dcs = createFakeDeckHook()   dcs.at Map id -> { f, r, h, up } · dcs.orders [order, …] as told · dcs.isUp, dcs.mission · evalHook(lua) · step() · destroy(id)

const W = require('../../src/flight/ship/deck/way.js');

function createFakeDeckHook() {
  const dcs = { at: new Map(), orders: [], questions: [], isUp: true, mission: 1, version: 2, dead: new Set() }, moving = new Map();
  const point = ([f, r, h]) => ({ f, r, h });
  const answers = {
    hello: () => ({ ok: true, version: 4, mission: dcs.mission, deck: dcs.version }),
    look: () => ({ ok: true, mission: dcs.mission, aircraft: [] }),
    deck(q) {
      for (const o of q.orders) {
        dcs.orders.push(o);
        if (dcs.dead.has(o.id)) continue;
        const m = moving.get(o.id);
        if (o.legs && m?.key !== o.key) moving.set(o.id, { ...o, legs: o.legs.map(l => l.map(point)) });
        else if (m?.key === o.key) m.isHeld = o.isHeld;
      }
      return { ok: true };
    },
    deckLook: () => ({ ok: true, mission: dcs.mission, objects: [...moving].map(([id, m]) => ({ id, key: m.key, alongM: m.alongM, isThere: m.isThere === true, ...dcs.at.get(id) })) }),
  };
  return Object.assign(dcs, {
    evalHook: async (lua) => { const q = JSON.parse(JSON.parse(/call\((".*")\)$/.exec(lua)[1])); dcs.questions.push(q); return dcs.isUp ? answers[q.do](q) : { ok: false, why: 'away' }; },
    step() {
      for (const [id, m] of moving) {
        const end = W.lengthOf(m.legs);
        if (!m.isHeld) m.alongM = Math.min(end, m.alongM + m.fastMs);
        m.isThere = m.alongM >= end;
        const p = end === 0 ? m.legs[0][0] : W.along(m.legs, m.alongM);
        dcs.at.set(id, { f: p.f, r: p.r, h: p.h, up: m.up ?? dcs.at.get(id)?.up });
      }
    },
    /** DCS has it no more: the hook lets go of it, also when it is told again. */
    destroy(id) { dcs.dead.add(id); moving.delete(id); dcs.at.delete(id); },
    /** DCS runs another mission, or was started again. */
    restart() { moving.clear(); dcs.at.clear(); dcs.mission += 1; },
  });
}

module.exports = { createFakeDeckHook };
