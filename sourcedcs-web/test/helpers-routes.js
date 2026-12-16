'use strict';
/* Shared harness for the airspace tests: test/helpers/boot.js with the airspace
   and booking routers and a fake SOT (`fake`, test/helpers/fake-sot.js). */
const { boot: bootApp, tokens } = require('./helpers/boot');
const { createFakeSot } = require('./helpers/fake-sot');

async function boot({ bookings = [], resources = {}, env = {} } = {}) {
  const fake = createFakeSot();
  const h = await bootApp({
    routers: ['airspaces', 'bookings'], sot: fake, env,
    files: { 'bookings.json': bookings, 'booking-resources.json': resources },
  });
  return { ...h, fake };
}

const iso = (offsetH) => new Date(Date.now() + offsetH * 3600 * 1000).toISOString();

module.exports = { tokens, boot, iso };
