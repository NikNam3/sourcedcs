'use strict';

// crc-sync's client for the SOT (docs/adr/0167, docs/wip/DES-SSOT.md). Built once, by the composition root, from the
// injected env. Without the SOT's URL or crc-sync's key there is no client: the readers then answer as if the SOT had
// said NOT_CONFIGURED, and nothing falls back to asking DCS.

const log = require('./log').logger('sot');

/**
 * @param {object} env the injected environment: CRCSYNC_SOT_URL, SOT_KEY_CRC_SYNC
 * @param {{createSotClient?: Function}} [seams] tests pass a fake
 * @returns {object|null} a sot-client, or null when either value is missing
 */
function createSot(env, { createSotClient } = {}) {
  const baseUrl = env.CRCSYNC_SOT_URL || '';
  const appKey = env.SOT_KEY_CRC_SYNC || '';
  if (!baseUrl || !appKey) {
    log.warn('no source of truth configured: the mission clock shows the wall clock and flight plans are unavailable', {
      missing: [!baseUrl && 'CRCSYNC_SOT_URL', !appKey && 'SOT_KEY_CRC_SYNC'].filter(Boolean),
    });
    return null;
  }
  const create = createSotClient || require('sot-client').createSotClient;
  return create({ baseUrl, appKey });
}

module.exports = { createSot };
