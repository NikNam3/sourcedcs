// The airspaces of the approved mockup as the SOT's records (DES-SSOT-P05-AIRSPACE.md §5.1), one of each kind, and the
// clock they are tested against: 16 December 2026, 1842 real time.

export const THEATER = 'Syria';
export const msl = (value) => ({ value, unit: 'MSL' });
export const fl = (value) => ({ value, unit: 'FL' });
export const agl = (value) => ({ value, unit: 'AGL' });

/** A real instant of the test day, from `1842` (next day: `at('0010', 1)`). */
export const at = (hhmm, day = 0) => Date.UTC(2026, 11, 16 + day, Number(hhmm.slice(0, 2)), Number(hhmm.slice(2)));
export const NOW = at('1842');

const base = (airspaceId, kind, name, over) => ({ airspaceId, theater: THEATER, kind, name, controllingPositionId: null,
  sourceText: null, origin: { from: 'HAND', id: null }, handSet: [], ...over });
const polygon = (...points) => ({ source: 'POLYGON', points });
const circle = (lat, lon, radiusNm, cut = null) => ({ source: 'CIRCLE', centre: { lat, lon }, radiusNm, cut });

const area = (id, name, type, floor, ceiling, geometry, over = {}) => base(id, 'AREA', name, { type, floor, ceiling, geometry,
  controllingPositionId: 'CTR', usingPositionId: 'OPS', boundaryExempt: false, workingFrequencyMhz: null, ...over });
const jurisdiction = (id, name, airspaceClass, floor, ceiling, geometry, ownerPositionIds, over = {}) => base(id, 'JURISDICTION', name, {
  airspaceClass, vfrService: null, floor, ceiling, geometry, ownerPositionIds, excludes: [], ...over });
const leg = (name, lat, lon, floor, ceiling, widthNm) => ({ fix: { name, lat, lon }, floor, ceiling, widthNm });

export const MOAE = area('MOAE', 'MOA EAST', 'MOA', msl(5000), fl(300), polygon([37.62, 36.35], [37.72, 37.25], [37.2, 37.45], [37.08, 36.5]));
export const MOAN = area('MOAN', 'MOA NORTH', 'MOA', msl(10000), fl(400), polygon([38.15, 34.5], [38.25, 35.7], [37.75, 35.75], [37.65, 34.6]));
export const W12 = area('W-12', 'W-12', 'WARNING', null, fl(350), polygon([36.2, 33.95], [36.2, 35.15], [35.75, 35.15], [35.75, 34.15]));
export const R101 = area('R-101', 'R-101', 'RESTRICTED', null, msl(12000), polygon([37.6, 33.7], [37.6, 34.15], [37.3, 34.15], [37.3, 33.7]));
export const BULL = area('BULL', 'BULL', 'ATCAA', fl(300), fl(450), polygon([38.35, 36.1], [38.35, 37.3], [37.98, 37.3], [37.98, 36.1]));
export const P7 = area('P-7', 'P-7', 'PROHIBITED', null, null, circle(36.25, 36.75, 5));
export const A211 = area('A-211', 'A-211', 'ALERT', null, msl(6000), polygon([37.2, 35.85], [37.2, 36.2], [36.98, 36.2], [36.98, 35.85]));
export const LTAN_B = jurisdiction('LTAN-B', 'KONYA', 'B', null, msl(10000), circle(37.98, 32.75, 18), ['CTR']);
export const LTAG_CZ = jurisdiction('LTAG-CZ', 'LTAG CTR (control zone)', 'D', null, msl(3000), circle(37.0, 35.43, 5), ['LC', 'GC']);
export const LTAG_RAPCON = jurisdiction('LTAG-RAPCON', 'INCIRLIK RAPCON', null, null, fl(280), circle(37.0, 35.43, 60), ['AP', 'PAR'],
  { vfrService: 'IFR_SEPARATED', excludes: ['LTAG-CZ'] });
export const SYRIA_CENTER = jurisdiction('SYRIA-CENTER', 'SYRIA CENTER', null, null, null, polygon([39.5, 30.5], [39.5, 41], [32, 41], [32, 30.5]), ['CTR'],
  { vfrService: 'ADVISORY', excludes: ['LTAG-CZ', 'LTAG-RAPCON', 'LTAN-B'] });
export const IR107 = base('IR-107', 'ROUTE', 'IR-107', { type: 'IR', usingPositionId: 'OPS', controllingPositionId: 'CTR', defaultWidthNm: 6, workingFrequencyMhz: null,
  legs: [leg('ALFA', 36.72, 33.45, agl(500), msl(5000), null), leg('BRAVO', 37.02, 34.3, agl(500), msl(5000), 4), leg('CHARL', 37.42, 34.75, msl(1000), msl(5000), null),
    leg('DELTA', 37.42, 35.6, null, null, null)] });

export const AREAS = [MOAE, MOAN, W12, R101, BULL, P7, A211, LTAN_B, LTAG_CZ, LTAG_RAPCON, SYRIA_CENTER, IR107];

/** A booking as crc-sync reads it: real ms, limits resolved. */
export const booking = (id, airspaceId, floor, ceiling, start, end, callsigns = []) => ({ id, airspaceId, startMs: at(start), endMs: at(end), floor, ceiling, callsigns });
export const B1 = booking('b1', 'MOAE', msl(5000), msl(15000), '1800', '1930');
export const B2 = booking('b2', 'MOAE', msl(16000), msl(25000), '1830', '1900');
