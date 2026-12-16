'use strict';
/* sourcedcs-web's client for the SOT (docs/adr/0167, docs/wip/DES-SSOT-P04.md
   section 5.2). Built once, on first use, from SOURCEDCS_SOT_URL and
   SOT_KEY_SOURCEDCS_WEB. Without either there is no client, and the routes
   that need it answer 503. */
const log = require('./logger');

let client;

function getSot() {
  if (client !== undefined) return client;
  const baseUrl = process.env.SOURCEDCS_SOT_URL || '';
  const appKey = process.env.SOT_KEY_SOURCEDCS_WEB || '';
  if (!baseUrl || !appKey) {
    log.warn('[sot] no source of truth configured (' +
      [!baseUrl && 'SOURCEDCS_SOT_URL', !appKey && 'SOT_KEY_SOURCEDCS_WEB'].filter(Boolean).join(', ') +
      ' unset): flight plans, airspaces and airspace bookings are unavailable');
    client = null;
    return client;
  }
  client = require('sot-client').createSotClient({ baseUrl, appKey });
  return client;
}

/* Tests pass a fake, or null for "not configured"; undefined builds it again from the env. */
function setSotForTest(fake) { client = fake; }

module.exports = { getSot, setSotForTest };
