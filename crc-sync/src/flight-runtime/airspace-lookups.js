'use strict';

// What the flight machines ask about airspace (docs/wip/DES-AIRSPACE.md §3.3), answered by the one reader
// (src/airspace/areas.js). A block is in hundreds of feet, as altitudes are typed: 001 for the surface, 999 for no limit.
//   airspace(id)   { id, rule, usingPositionId, controllingPositionId, hot: [{ bookingId, lo, hi, text }], band: { lo, hi } }, `rule` kinds.js
//                  entryRule's, `hot` its blocks that run now, from the lowest, `band` its own limits; null for no such airspace
//   classB()       the ids of the Class B airspaces
//   irRoutes()     the ids of the IR routes
//   hotAirspaces() the ids of those with a block that runs now

const { bandFt, bandText } = require('../airspace/limits.js');
const { entryRule } = require('../airspace/kinds.js');

const [LOWEST, HIGHEST] = [1, 999];
const clamp = (hundreds) => Math.min(HIGHEST, Math.max(LOWEST, hundreds));

function hundreds(band) {
  const { lo, hi } = bandFt(band);
  return { lo: clamp(Math.ceil(lo / 100)), hi: clamp(Math.floor(hi / 100)) };
}
const hotBlock = (booking) => ({ bookingId: booking.id, ...hundreds(booking), text: bandText(booking) });

/** @param {object} areas the airspace reader */
function airspaceLookups(areas) {
  const withRule = (rule) => areas.all().filter(a => entryRule(a) === rule).map(a => a.airspaceId).sort();
  return {
    airspace(id) {
      const area = areas.get(id);
      return area && { id, rule: entryRule(area), usingPositionId: area.usingPositionId ?? null, controllingPositionId: area.controllingPositionId ?? null,
        band: hundreds(area), hot: areas.running(id).map(hotBlock).sort((a, b) => a.lo - b.lo) };
    },
    hotAirspaces: () => areas.all().map(a => a.airspaceId).filter(id => areas.running(id).length > 0).sort(),
    classB: () => withRule('CLASS_B'),
    irRoutes: () => withRule('IR'),
  };
}

module.exports = { airspaceLookups };
