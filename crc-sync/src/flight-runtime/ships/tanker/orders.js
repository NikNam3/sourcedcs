'use strict';

// The recovery tankers' orders: the common ones (flown/orders.js) with the tanker's Lua, and its speed alone, which leaves a jet on the hose.

const lua = require('./dcs-tanker-lua.js');
const { createFlownOrders, M_PER_FT } = require('../flown/orders.js');

/** @param {{ orders, clock, wallClock, windAt, log }} d as createFlownOrders */
function createTankerOrders(d) {
  const flown = createFlownOrders({ ...d, label: 'tanker', notOnDeck: 'the recovery tanker does not stand on deck', lua });
  return {
    ...flown,
    fly(slot, way, plan) {
      if (flown.fly(slot, way, plan)) slot.speedKt = null;
    },
    speed(slot, kt, { course, altFt }) {
      const was = slot.speedKt;
      const text = lua.speedLua({ name: slot.name, ms: flown.inAir(kt, course, altFt * M_PER_FT) });
      if (flown.send(slot, 'speed', text, () => {}, () => { slot.speedKt = was; })) Object.assign(slot, { speedKt: kt, speedAt: d.clock.now() });
    },
    linkAnew(slots) {
      for (const slot of slots.filter(s => s.isOpen)) slot.speedKt = null;
      flown.linkAnew(slots);
    },
  };
}

module.exports = { createTankerOrders };
