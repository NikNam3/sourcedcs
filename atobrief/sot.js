'use strict';
/* atobrief's client for the SOT (docs/adr/0167, docs/wip/DES-SSOT-P05.md
   section 5.4): it reads SAM units and weapon codes, and sends nothing. Built
   once, on first use, from ATOBRIEF_SOT_URL and SOT_KEY_ATOBRIEF. Without
   either there is no client, and /refdata/v1 answers 503. */
const log = require('./logger');

let client;

function getSot() {
  if (client !== undefined) return client;
  const baseUrl = process.env.ATOBRIEF_SOT_URL || '';
  const appKey = process.env.SOT_KEY_ATOBRIEF || '';
  if (!baseUrl || !appKey) {
    log.warn('[sot] no source of truth configured (' +
      [!baseUrl && 'ATOBRIEF_SOT_URL', !appKey && 'SOT_KEY_ATOBRIEF'].filter(Boolean).join(', ') +
      ' unset): SAM systems and weapon codes are unavailable');
    client = null;
    return client;
  }
  client = require('sot-client').createSotClient({ baseUrl, appKey });
  return client;
}

/* Tests pass a fake, or null for "not configured"; undefined builds it again from the env. */
function setSotForTest(fake) { client = fake; }

module.exports = { getSot, setSotForTest };
