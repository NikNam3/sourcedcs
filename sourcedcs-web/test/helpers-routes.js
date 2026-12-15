'use strict';
/* Shared harness for the airspace booking tests: test/helpers/boot.js with the
   bookings router, a fake crc-sync client and a fake SOT (`fake`,
   test/helpers/fake-sot.js). */
const { boot: bootApp, tokens } = require('./helpers/boot');
const { createFakeSot } = require('./helpers/fake-sot');

function fakeRegistry(theaters) {
  const calls = { list: [], fresh: [] };
  return {
    calls,
    listTheaters: async () => ({ ok: true, theaters: Object.keys(theaters).map(t => ({ theater: t, count: theaters[t].length })) }),
    listAirspaces: async (t, o) => {
      calls.list.push(t); if (o && o.fresh) calls.fresh.push(t);
      if (theaters === null || theaters[t] === 'DOWN') return { ok: false, reason: 'crc-sync unreachable: ECONNREFUSED' };
      return { ok: true, theater: t, airspaces: (theaters[t] || []).map(d => ({ definition: d, defRev: 1, state: 'RETURNED' })) };
    },
    mutateAirspace: async () => ({ ok: true, status: 200, ack: {} }),
  };
}
const def = (airspaceId, lo, hi, extra) => Object.assign({ airspaceId, name: airspaceId + ' NAME', kind: 'AREA', altLowerFt: lo, altUpperFt: hi, workingFrequencyMhz: 251 }, extra);

async function boot(registry, { bookings = [], resources = {} } = {}) {
  const fake = createFakeSot();
  const h = await bootApp({
    routers: ['bookings'], sot: fake, files: { 'bookings.json': bookings, 'booking-resources.json': resources },
  });
  h.req('crcsync-client').setClient(registry);
  return { ...h, fake };
}

const iso = (offsetH) => new Date(Date.now() + offsetH * 3600 * 1000).toISOString();

module.exports = { tokens, boot, fakeRegistry, def, iso };
