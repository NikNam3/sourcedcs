'use strict';

/* Seeds the harness's SOT the way sourcedcs-web writes it: a `send` with the web's harness key (harness-env.js). crc-sync
 * reads flight plans (`flight-plans.dd1801`) and airspace bookings (`bookings.airspace`) only from the SOT, so a spec
 * that needs a filed plan or a booking sends one here. The SOT lives for the whole run and keeps across crc-sync's
 * resets: a spec removes what it sent (`delete` a plan, `cancel` a booking) with the id the send gave back.
 */

const { createSotClient } = require('../../../sot-client');
const { SOT_WEB_KEY, SOT_ADMIN_KEY, sotPort, syncPortOf } = require('./harness-env');

const baseUrl = `http://127.0.0.1:${sotPort(syncPortOf(Number(process.env.E2E_LANE || 0)))}`;
const sot = createSotClient({ baseUrl, appKey: SOT_WEB_KEY });
// App admin, as the supervisor's imports and the human's send.ts: the only way a spec puts a station frequency back
// (crc-sync docs/adr/0171), since the web is no sender of frequencies.all.
const admin = createSotClient({ baseUrl, appKey: SOT_ADMIN_KEY });

/**
 * Sends one change as sourcedcs-web; throws when the SOT refuses it, so a spec never runs on a seed that did not land.
 * @returns {Promise<unknown>} what the domain handed back (a new record's `{ id }`)
 */
async function seedSot(domain, item, body) {
  const sent = await sot.send(domain, item, body, { sub: 'e2e-harness', name: 'E2E HARNESS' });
  if (!sent.ok) throw new Error(`seedSot ${domain}.${item}: ${sent.status} ${sent.error}${sent.detail ? ` (${sent.detail})` : ''}`);
  return sent.result;
}

/**
 * Puts the station frequencies back as the harness imported them (`mhzByKey`, a put each) and deletes `gone` keys a spec
 * may have added (a key that is not there is fine). For a spec's afterEach, so a test that failed half way leaves the
 * lane's SOT as the next spec expects it. Throws on any other refusal.
 */
async function restoreFrequencies(mhzByKey, gone = []) {
  const actor = { sub: 'e2e-harness', name: 'E2E HARNESS' };
  for (const [key, mhz] of Object.entries(mhzByKey)) {
    const sent = await admin.send('frequencies', 'all', { op: 'put', key, record: { mhz } }, actor);
    if (!sent.ok) throw new Error(`restoreFrequencies ${key}: ${sent.status} ${sent.error}`);
  }
  for (const key of gone) {
    const sent = await admin.send('frequencies', 'all', { op: 'delete', key }, actor);
    if (!sent.ok && sent.status !== 404) throw new Error(`restoreFrequencies delete ${key}: ${sent.status} ${sent.error}`);
  }
}

module.exports = { seedSot, restoreFrequencies };
