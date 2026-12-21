'use strict';

// Follows the SOT's sim.weather (V26-PLAN-4A step 3, ADR 0186) with the collection follower (collection-follower.js),
// started and stopped with the other SOT followers (app/sot-collections.js). The briefing weather does not change
// within a mission, so an OK answer kept while the SOT is unreachable (`old`) still counts, but only for the mission it
// belongs to: another mission's weather is no weather. The per-field numbers are field-weather.js's.

const { followCollection } = require('./collection-follower');

/**
 * @param {object} d
 * @param {() => string|null} d.missionId the SOT mission crc-sync is in (MissionSession#missionId)
 * @param {(known: object) => void} [d.onAnswer] every answer read
 * @returns {{ start: (sot: object|null) => void, stop: () => void, weather: () => object|null, reason: () => string }}
 *   `weather()` is the current mission's sim.weather value or null; `reason()` why it is null
 */
function createWeatherFollower({ missionId, onAnswer = () => {} }) {
  let follower = null;
  const last = () => (follower ? follower.last() : null);
  const stop = () => { if (follower) follower.stop(); follower = null; };
  return {
    start(sot) {
      stop();
      follower = followCollection({ sot, domain: 'sim', item: 'weather', onAnswer });
    },
    stop,
    weather() {
      const known = last();
      if (!known || known.state !== 'OK') return null;
      return known.value.missionId === missionId() ? known.value : null;
    },
    reason() {
      const known = last();
      if (!known) return 'NO_ANSWER';
      if (known.state !== 'OK') return known.reason;
      return known.value.missionId === missionId() ? 'OK' : 'OTHER_MISSION';
    },
  };
}

module.exports = { createWeatherFollower };
