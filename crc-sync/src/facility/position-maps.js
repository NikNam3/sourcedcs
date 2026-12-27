'use strict';

// The maps a Position works on (docs/adr/0201), sent with the snapshot's `facilityTopology`: the client offers these and no others, and
// opens the first when the Position is taken. By what the Position does, so a new Position of a known role needs nothing here.
//
//   mapsAt(positionId, directory) -> [{ type, field?, at?, ends? }]
//
// `type` is a map type of crc-desktop's maps/map-types.js. A GROUND map is one airfield's: one entry for each field the Position works,
// with its runway ends (`{ name, lat, lon }`) and their middle as `at` ({ lat, lon }, or null when the file has no runway).

//   panelsAt(positionId, directory) -> [dock panel id]
//
// The panels that open with the Position, ids of crc-desktop's dock-handle.js. A Position that has some works on them, so none of its maps
// opens by itself; they are offered as ever.

const { ROLES } = require('./roles');

const GROUND = 'GROUND', APPROACH = 'APPROACH', CENTER = 'CENTER', TACTICAL = 'TACTICAL';

/** The first is what opens. The tower looks at its runways first and at its radar display second. */
const MAPS_OF = Object.freeze({
  [ROLES.OPS]: [GROUND],
  [ROLES.CD]: [GROUND],
  [ROLES.GC]: [GROUND],
  [ROLES.LC]: [GROUND, APPROACH],
  [ROLES.LOCAL_ASSIST]: [GROUND, APPROACH],
  [ROLES.AP]: [APPROACH],
  [ROLES.PAR]: [APPROACH],
  [ROLES.CTR]: [CENTER],
  [ROLES.TAC_C2]: [TACTICAL],
  [ROLES.AIC]: [TACTICAL],
  [ROLES.GCI]: [TACTICAL],
  [ROLES.JTAC]: [TACTICAL],
  [ROLES.CV_MARSHAL]: [APPROACH],
  [ROLES.CV_PRIFLY]: [APPROACH],
  [ROLES.CV_APP]: [APPROACH],
  [ROLES.CV_DEP]: [APPROACH],
  [ROLES.CV_BRIDGE]: [APPROACH],
  [ROLES.CV_HANDLER]: [APPROACH],
  [ROLES.CV_STRIKE]: [APPROACH],
});

/** What each works with at the ship: STRIKE on the map, the others on her own displays. */
const PANELS_OF = Object.freeze({
  [ROLES.CV_MARSHAL]: ['marshalmap'],
  [ROLES.CV_APP]: ['approachmap'],
  [ROLES.CV_DEP]: ['departuremap'],
  [ROLES.CV_BRIDGE]: ['bridgeradar'],
  [ROLES.CV_PRIFLY]: ['prifly'],
  [ROLES.CV_HANDLER]: ['flightdeck'],
});

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function groundOf(field, directory) {
  const ends = directory.endsOfField(field).flatMap((end) => {
    const at = directory.endGeometry(end)?.threshold;
    return at ? [{ name: end.slice(end.indexOf('/') + 1), lat: at.lat, lon: at.lon }] : [];
  });
  return { type: GROUND, field, ends, at: ends.length ? { lat: mean(ends.map(e => e.lat)), lon: mean(ends.map(e => e.lon)) } : null };
}

/** @param {string} positionId @param {object} directory facility/directory.js @returns {{ type: string, field?: string, at?: object|null, ends?: object[] }[]} */
function mapsAt(positionId, directory) {
  return (MAPS_OF[directory.roleOf(positionId)] ?? []).flatMap(type => (type === GROUND
    ? directory.fieldsOf(positionId).map(field => groundOf(field, directory))
    : [{ type }]));
}

/** @param {string} positionId @param {object} directory @returns {string[]} */
const panelsAt = (positionId, directory) => [...(PANELS_OF[directory.roleOf(positionId)] ?? [])];

module.exports = { mapsAt, panelsAt, MAPS_OF };
