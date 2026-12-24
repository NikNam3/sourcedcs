'use strict';

// Settings saved before every map had its settings in one place (docs/adr/0211), taken over once and then forgotten. The keys are
// written out: the radio-only page loads the settings too and knows no maps. Pure, and a leaf.

const SCALES = [0.7, 0.85, 1, 1.25, 1.5]; // map-types.js SCALE_OF_SIZE
const FINALS = [10, 15, 25, 40];
const HISTORY_MOST = 5;
const TYPES = ['CENTER', 'APPROACH', 'GROUND', 'TACTICAL'];
const nearest = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

/** Old key -> the new values it says. A switch stands for the maps that had it. */
const TAKEN = {
  scale: (v) => (isNumber(v) ? Object.fromEntries(TYPES.map(t => [`map${t}size`, nearest(SCALES, v) + 1])) : {}),
  trailLength: (v, old) => ({ mapTACTICALhistory: old.trailEnabled === false ? 0 : isNumber(v) ? Math.max(0, Math.min(HISTORY_MOST, Math.round(v))) : HISTORY_MOST }),
  shipsEnabled: (v) => ({ mapTACTICALships: v === true }),
  showDatalinkLocks: (v) => ({ mapTACTICALlocks: v !== false }),
  drawingsEnabled: (v) => ({ mapTACTICALdrawings: v !== false }),
  showElevation: (v) => ({ mapTACTICALcontours: v === true }),
  conflictAlertPaths: (v) => Object.fromEntries(['CENTER', 'APPROACH', 'TACTICAL'].map(t => [`map${t}conflict`, v !== false])),
  extCenterlineNm: (v) => (isNumber(v) ? { mapAPPROACHfinal: FINALS[nearest(FINALS, v)] } : {}),
  lightMode: (v, old) => ({ theme: v ? (old.blackWhite ? 'WHITE' : 'LIGHT') : (old.blackWhite ? 'BLACK' : 'GREY') }),
};
const GONE = ['blackWhite', 'trailEnabled', 'trailIntervalMs', 'pplEnabled', 'pplDuration', 'fadeGraceMs', 'textMarksEnabled', 'airportSurface', 'navDeclutter',
  'navDeclutter5', 'navDeclutterOffH70', 'declutter', 'declutterOffH6', 'airspaceMenu', 'conflictAlertMarker', 'atcMapBackground', 'braColor', 'colFriendly',
  'colBogey', 'colNeutral', 'colBandit', 'colHostile', 'colEmergGen', 'colEmergRadio', 'colEmergHijack', 'colRangeRing', 'colNavpoint'];

/** @param {object} saved as read from storage @returns {object} the same without the old keys */
export function migrateSettings(saved) {
  const taken = Object.assign({}, ...Object.keys(TAKEN).filter(k => k in saved).map(k => TAKEN[k](saved[k], saved)));
  const rest = Object.fromEntries(Object.entries(saved).filter(([k]) => !(k in TAKEN) && !GONE.includes(k)));
  return { ...taken, ...rest };
}
