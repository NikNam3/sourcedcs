'use strict';

// Sends the orders of the aircraft crc-sync flies from a ship (docs/adr/0225, 0230), through the one queue for DCS (src/dcs-orders.js): one open order for each, and
// one that got no answer is due again, for whoever asks next then says what is true then. What it does to a slot (slot.js) is written here and nowhere else.
//   canSend(slot) · send · wait · spawn · start · fly · home · remove · linkAnew · fuel · inAir(kt, course, altM) a speed over the ground as true airspeed, m/s

const { removeLua } = require('../../../traffic/dcs-lua.js');
const { throughAir } = require('../../../wind.js');
const { bearingDeg } = require('../../../geo.js');
const { MS_PER_KT } = require('../../../units');

const SEC = 1000;
const M_PER_FT = 0.3048;
const LB_PER_KG = 2.20462;
const RETRY_MS = 10 * SEC;
const FIRST_WAIT_MS = 60 * SEC;
const MOST_WAIT_MS = 15 * 60 * SEC;

/**
 * @param {{ label, notOnDeck, lua, orders: { canAsk, ask }, clock: { now() }, wallClock: { now() }, windAt: (altM) => object, log: { warn } }} d
 *   `label` its kind, `notOnDeck` the log's words when it does not appear
 *   `lua` { spawnLua({ ...slot, ship }), startLua(name), routeLua({ ...slot, points }), homeLua({ ...slot, ship }), fuelLua(names) }
 */
function createFlownOrders({ label, notOnDeck, lua, orders, clock, wallClock, windAt, log }) {
  const canSend = (slot) => !slot.isOpen && wallClock.now() >= slot.retryAt && orders.canAsk({ isPatient: true });

  function send(slot, what, text, onOk, onRefused = () => {}) {
    if (!canSend(slot)) return false;
    slot.isOpen = orders.ask(`${label} ${slot.side}: ${what}`, text, (ok, answer) => {
      slot.isOpen = false;
      if (ok) onOk(answer);
      else { slot.retryAt = wallClock.now() + RETRY_MS; onRefused(answer); }
    }, { isPatient: true });
    return slot.isOpen;
  }

  /** It did not appear, or not for long: later again, each time later. */
  function wait(slot, why) {
    const waitMs = Math.min(MOST_WAIT_MS, FIRST_WAIT_MS * 2 ** slot.tries);
    if (slot.why !== why) log.warn(notOnDeck, { ship: slot.ship, side: slot.side, why });
    Object.assign(slot, { asked: null, tries: slot.tries + 1, notBefore: wallClock.now() + waitMs, why });
  }

  const inAir = (kt, course, altM) => throughAir(course, kt, windAt(altM)).kt * MS_PER_KT;
  function points(way, altFt) {
    const altM = altFt * M_PER_FT;
    return way.points.map(({ lat, lon, kt }, i, all) => {
      const [a, b] = i === 0 ? [all[0], all[1]] : [all[i - 1], all[i]];
      return { lat, lon, altM, ms: inAir(kt, bearingDeg(a.lat, a.lon, b.lat, b.lon), altM) };
    });
  }

  return {
    canSend, send, wait, inAir,
    spawn(slot, window, ship, more = {}) {
      const asked = { at: wallClock.now(), window };
      if (send(slot, 'to the deck', lua.spawnLua({ ...slot, ship, ...more }), () => {}, (answer) => { if (answer) wait(slot, answer.why ?? 'NO_ANSWER'); })) // without an answer it may still appear: slot.js looks
        slot.asked = asked;
    },
    start: (slot) => send(slot, 'start', lua.startLua(slot.name), () => { slot.startedAt = wallClock.now(); }),
    /** @returns {boolean} whether it was sent */
    fly(slot, way, plan) {
      const isSent = send(slot, way.kind, lua.routeLua({ ...slot, points: points(way, plan.altFt) }), () => {}, () => { slot.way = null; });
      if (isSent) Object.assign(slot, { way, plan, wayAt: clock.now() });
      return isSent;
    },
    home: (slot, ship, done = () => {}) => send(slot, 'home', lua.homeLua({ ...slot, ship }), (answer) => { Object.assign(slot, { homeAt: wallClock.now(), way: null }); done(answer); }),
    remove(slot, done = () => {}) {
      if (send(slot, 'off the deck', removeLua([slot.name]), done)) slot.removedAt = wallClock.now();
    },
    /** DCS is there anew and answers no question from before: what was under way is asked again. */
    linkAnew(slots) {
      for (const slot of slots.filter(s => s.isOpen)) Object.assign(slot, { isOpen: false, way: null });
    },
    /** The fuel of these: into each slot, once, in mission time. */
    fuel(slots) {
      if (!slots.length || !orders.canAsk({ isPatient: true })) return;
      const at = clock.now();
      const sent = orders.ask(`${label}: fuel`, lua.fuelLua(slots.map(s => s.name)), (ok, answer) => {
        for (const slot of slots) { const kg = ok ? answer.fuel?.[slot.name] : null; if (Number.isFinite(kg)) slot.fuel = { lb: kg * LB_PER_KG, at }; }
      }, { isPatient: true });
      if (sent) for (const slot of slots) slot.fuelAskedAt = at;
    },
  };
}

module.exports = { createFlownOrders, M_PER_FT };
