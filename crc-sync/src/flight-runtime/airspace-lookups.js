'use strict';

// What the flight machines ask about airspace (docs/wip/DES-AIRSPACE.md §3.3), answered by the one reader
// (src/airspace/areas.js). A block is in hundreds of feet, as altitudes are typed: 001 for the surface, 999 for no limit.
//   airspace(id)   { id, rule, usingPositionId, controllingPositionId, hot: [{ bookingId, lo, hi, text }] }, `rule` kinds.js
//                  entryRule's, `hot` its blocks that run now, from the lowest; null for no such airspace
//   classB()       the ids of the Class B airspaces
//   hotAirspaces() the ids of those with a block that runs now

const { bandFt, bandText } = require('../airspace/limits.js');
const { entryRule } = require('../airspace/kinds.js');

const [LOWEST, HIGHEST] = [1, 999];
const clamp = (hundreds) => Math.min(HIGHEST, Math.max(LOWEST, hundreds));

function hotBlock(booking) {
  const { lo, hi } = bandFt(booking);
  return { bookingId: booking.id, lo: clamp(Math.ceil(lo / 100)), hi: clamp(Math.floor(hi / 100)), text: bandText(booking) };
}

/** @param {object} areas the airspace reader */
function airspaceLookups(areas) {
  return {
    airspace(id) {
      const area = areas.get(id);
      return area && { id, rule: entryRule(area), usingPositionId: area.usingPositionId ?? null, controllingPositionId: area.controllingPositionId ?? null,
        hot: areas.running(id).map(hotBlock).sort((a, b) => a.lo - b.lo) };
    },
    hotAirspaces: () => areas.all().map(a => a.airspaceId).filter(id => areas.running(id).length > 0).sort(),
    classB: () => areas.all().filter(a => entryRule(a) === 'CLASS_B').map(a => a.airspaceId).sort(),
  };
}

module.exports = { airspaceLookups };
