'use strict';

// The facility-config getters that join a facility file with the frequencies.all answer (docs/adr/0171): the Position
// frequencies and the single frequency approach's pool. The files name only who works which frequency
// (frequency-config.js); the values are the SOT's, held here in memory only, set by service-frequencies.js and never
// written to a file.

const frequencyConfig = require('./frequency-config');
const { deepClone } = require('./facility-lookup');

/** @param {() => Map<string, object>} configs  the live configs, keyed by facilityId */
function createFrequencyGetters(configs) {
  // The last frequencies.all answer's records by key, null with no answer.
  let frequencyRecords = null;

  /** Replaces the frequency overlay: the answer's records, `Map<key, {mhz, ...}>`, or null with no answer (service-frequencies.js). */
  function setFrequencyOverlay(records) {
    frequencyRecords = records ? new Map([...records].map(([key, r]) => [key, { ...r }])) : null;
  }

  /** A Facility's Position frequencies, `{ <Position>: [ { label: service, mhz } ] }`: its positionServices joined with the answer; `{}` with none (frequency-config.js). */
  function getPositionFrequencies(facilityId) {
    const config = configs().get(facilityId);
    return config ? frequencyConfig.positionFrequencies(config, frequencyRecords) : {};
  }

  /**
   * A Facility's single frequency approach (docs/adr/0117), its pool as Racks `[{ rackId: 'freq-<n>', mhz, use, key }]`
   * from the answer (frequency-config.js's sfaPool: `mhz: null` for a number with no record), or null when it has none.
   */
  function getSingleFrequencyApproach(facilityId) {
    const config = configs().get(facilityId);
    if (!config || !config.singleFrequencyApproach) return null;
    const sfa = deepClone(config.singleFrequencyApproach);
    return { ...sfa, pool: frequencyConfig.sfaPool(sfa.pool, frequencyRecords) };
  }

  return { setFrequencyOverlay, getPositionFrequencies, getSingleFrequencyApproach };
}

module.exports = { createFrequencyGetters };
