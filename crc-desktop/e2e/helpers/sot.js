'use strict';

/* Seeds the harness's SOT the way sourcedcs-web writes it: a `send` with the web's harness key (harness-env.js). crc-sync
 * reads flight plans (`flight-plans.dd1801`) and airspace bookings (`bookings.airspace`) only from the SOT, so a spec
 * that needs a filed plan or a booking sends one here. The SOT lives for the whole run and keeps across crc-sync's
 * resets: a spec removes what it sent (`delete` a plan, `cancel` a booking) with the id the send gave back.
 */

const { createSotClient } = require('../../../sot-client');
const { SOT_WEB_KEY, sotPort, syncPortOf } = require('./harness-env');

const sot = createSotClient({
  baseUrl: `http://127.0.0.1:${sotPort(syncPortOf(Number(process.env.E2E_LANE || 0)))}`,
  appKey: SOT_WEB_KEY,
});

/**
 * Sends one change as sourcedcs-web; throws when the SOT refuses it, so a spec never runs on a seed that did not land.
 * @returns {Promise<unknown>} what the domain handed back (a new record's `{ id }`)
 */
async function seedSot(domain, item, body) {
  const sent = await sot.send(domain, item, body, { sub: 'e2e-harness', name: 'E2E HARNESS' });
  if (!sent.ok) throw new Error(`seedSot ${domain}.${item}: ${sent.status} ${sent.error}${sent.detail ? ` (${sent.detail})` : ''}`);
  return sent.result;
}

module.exports = { seedSot };
