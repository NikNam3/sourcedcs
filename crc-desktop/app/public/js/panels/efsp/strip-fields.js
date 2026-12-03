// Which Blocks a Strip shows as fields, and which indicator slots it draws.
// Pure data plus lookups — no DOM — so the node tests can hold it to the Block
// Maps and to the rules below without rendering anything. Everything left off a
// Strip here is still reachable in its expanded view (bay-view.js's
// _appendExpandedView), which is what makes trimming these lists legal.
//
// The layout these feed, and why the lists are per-Position (now per role, DES-ROLES §4.2) rather than
// per-strip-type, is docs/adr/0056.

// ── Fallback lists, by strip type ────────────────────────────────────────────────
//
// **The criterion is EDIT FREQUENCY, not interlock-ness.** Every Block is
// reachable from the expanded view, so reachability cannot be why these earn a
// field — what earns one is being read or edited on most Strips. A heading and
// an initial altitude are issued with every departure clearance; a radar vector
// is issued constantly. Every field costs Strip height, and Strip height costs
// Strips-visible-per-Bay. Keep these lists earned.
//
// Used for any (strip type, Position) pair COMPACT_BLOCKS_BY_ROLE does not name.
// STATE (25 / M25) is on no list: the Strip's tab header already says it.
//
// Filtered by the strip type's own Block Map before use (compactBlocksFor), so a
// Block listed here that a strip type does not have is dropped rather than drawn
// as an unlabelled field.
import { BLOCK_MAPS } from './strip-template.js';
import { carrierFlightCase } from './carrier-state.js';
import { hasMtrData } from './mtr-advisory.js';
import { facilityOfPosition, roleOf } from './facility-topology.js';
import { ROLES } from './roles.js';
import { getAirportSurfacePositions } from '../../airport-surface.js';
import { isFullRowBlock } from './route-row.js';
import { releaseFieldShown } from './release/release-text.js';

export const COMPACT_BLOCKS_SHARED = [
  '1', '3', '5', '5A', '7', '8', '8A', '8B', '9', '22', '24A', 'IFR', 'RSVC', 'SREG',
];

export const COMPACT_BLOCKS_BY_STRIP_TYPE = {
  // Heading and initial altitude: the two things a departure clearance issues
  // beyond the route.
  DEPARTURE:  [...COMPACT_BLOCKS_SHARED, '20', '21', '9A-SPEED'],
  // '7' is the ASSIGNED altitude on this strip type (annotation-routed, append-only);
  // the vector is the other constant.
  ARRIVAL:    [...COMPACT_BLOCKS_SHARED, '10', '9A-VECTOR', '9A-SPEED'],
  // '7' stays as the FILED request here; '7A' is the assignment beside it.
  OVERFLIGHT: [...COMPACT_BLOCKS_SHARED, '7A', '9A-VECTOR', '9A-SPEED'],
  MISSION:    ['M3', 'M1', 'M2', 'M4', 'M5', 'M6', 'M7'],
  // The carrier (crc-sync's docs/adr/0156): only what its controller needs, the side number leading. The callsign (C1)
  // is never on the face (set from the menu). compactBlocksFor() drops the squawk and the assignments for a Case I flight.
  CV_LAUNCH:   ['C18', 'C2', 'C20', '5', '9A-VECTOR', '9A-SPEED', '7A'],
  CV_RECOVERY: ['C18', 'C2', 'C12', 'C7', 'C8', '5', '9A-VECTOR', '9A-SPEED', '7A'],
  // PAR's FINAL (crc-sync docs/adr/0117): callsign, type, and the two the final controller types, HDG and ALT.
  FINAL:      ['C1', 'C2', '9A-VECTOR', '7A'],
  // crc-sync docs/adr/0146: the minimal VFR strip, everything it has on its face: callsign, type, code (if any), "VFR" and
  // the assigned altitude, heading, speed, and the runway (RUNWAY_WHERE_FIELD).
  VFR:        ['1', '3', '5', '7A', '9A-VECTOR', '9A-SPEED', '8A'],
};

// ── Per-Position lists ─────────────────────────────────────────────────────
//
// What each Position actually works. The rules they follow, so the next edit
// keeps to them (efsp-strip-fields.test.mjs holds every one):
//  - TYPE (3) already reads count/type/wake, so ACFT (3A) and WAKE (3B) never
//    get a field of their own.
//  - CID (4) and TAIL (3C) are on no Strip: nothing reads either at a glance.
//  - HOOK (3F) is Tower's alone (carrier control later), on an arrival's face only: a departure's hook is set in the
//    expanded view if it stays in the pattern (H164 FT-Q3 a). ORDNANCE (3G) is on
//    Tower's and OPS's face always (OPS records the load state, UI-A U1); on AP, CTR and every tactical Position it is on the
//    face only once it is set to something other than CLEAN — see
//    ORDNANCE_WHEN_SET below (decisions.md H55 and S-L12, crc-sync's
//    docs/adr/0069).
//  - A runway field only where the runway is worked: GC, LC, AP. OPS files the flight and CD clears it; neither
//    uses the runway (human 2026-12-02).
//  - FREQ (22) only where a controller works more than one frequency: AP and
//    CTR, and on their arrivals and overflights only: a departure's frequency is the one it calls on (human
//    2026-12-02). OPS, CD, GC and LC each sit on one.
//  - The assigned altitude (ALT) wherever a clearance is issued or worked: CD,
//    LC, AP, CTR. The assigned heading (HDG) only where aircraft are
//    vectored: AP and CTR (docs/adr/0058) — a departure clearance rarely
//    carries one.
//  - The TOFI fields (IFR, RSVC, SREG) and airspace ownership (24A) where TOFI
//    and airspace entry happen: CTR. SREG stays at AP too, because MARSA —
//    which AP can declare — writes it.
//  - TAXI (17) on GC's face and TAKEOFF (18) on LC's: the off-block call and the takeoff call are
//    what those two Positions receive and type (S-L16 W2, ADR 0073), and neither was on any face.
//  - RELEASE (14A, the release the flight has: crc-sync's `strip.release` stamp, docs/adr/0174) on a DEPARTURE at CD,
//    GC and LC: CD reads a hold into the clearance, GC paces the taxi to a release time, EDCT or call for release
//    (JO 7110.65 ¶4-3-4 d), LC clears for takeoff by it. Not at AP or CTR (DES-RELEASE-2 §8.2, superseding UI-A U5 there):
//    departure works the release on its cards, and gets the Strip airborne. On the face only while it says something
//    (WHEN_SET_BLOCKS): a standing release (AUTO) or one controller holding the whole stack (SELF) needs nobody's attention.
//  - The pattern cells P/S (9J-ENTRY) and OPT (9J-OPTION) where pattern traffic is worked: LC's arrivals and AP's
//    arrivals, so the pilot's intentions can be set before the transfer (crc-sync docs/adr/0126, H150). Not on LC's
//    departure face (H164 FT-Q3 a): a departure that stays in the pattern sets them in the expanded ▼ view.
//  - ATIS (10) on every ARRIVAL, whichever Position holds it (this table's rows and the strip type's fallback), and on
//    a DEPARTURE at GC and LC, where the pilot reports "with information X" at taxi and at the runway (human
//    2026-11-10, lane U-STRIP-ATIS; JO 7110.65 ¶2-9-2: ask for the code when the pilot does not state it). CD has
//    none on its face since 2026-12-02 (the human: it does not read the code into the clearance). Never prefilled: the Strip records what the pilot reported. These rows are keyed by role
//    (ADR 0056, re-keyed by DES-ROLES §4.2): a Position reads the row of its role (facility-topology.js roleOf).
//  - ALERT (14E) where an alert aircraft is ordered and moved: OPS sets it
//    (decisions.md H56), and every ground Position shows it: CD, GC, LC
//    (crc-sync docs/adr/0070).
export const COMPACT_BLOCKS_BY_ROLE = {
  DEPARTURE: {
    [ROLES.OPS]: ['1', '3', '5', '6', '7', '8', '8B', '9', '9F', '3D', '3E', '3G', '14E'],
    // CD reads the clearance in CRAFT order (FAA AIM 4-4-3: clearance limit, route, altitude, frequency, transponder):
    // DEST, STEREO, ALT, BEACON on one row, the departure, type, void time, the filed cruise altitude (CRUS ALT, 7) and
    // alert under it, the route last. The rows are FACE_ROW_STARTS_BY_ROLE's (human 2026-12-02). CRUS ALT is not a CRAFT
    // item (CRAFT's A is the assigned altitude, 21) but Mark Cleared needs it filed, so it sits with the non-CRAFT items
    // (human 2026-12-03), before the fields shown only when set, so it never moves.
    [ROLES.CD]:  ['1', '8B', '9F', '21', '5', '8', '3', '14D', '7', '14E', '14A', '9'],
    [ROLES.GC]: ['1', '3', '5', '8', '8A', '10', '14A', '14D', '17', '14E', '9A-TAXI'],
    [ROLES.LC]: ['1', '3', '5', '8A', '10', '21', '14A', '14D', '18', '3G', '14E'],
    [ROLES.AP]: ['1', '3', '5', '7', '8A', '9', '20', '21', '9A-SPEED', '5A', 'SREG'],
    [ROLES.CTR]: ['1', '3', '5', '7', '21', '20', '9A-SPEED', '8B', '9', '24A', 'IFR', 'RSVC', 'SREG', '5A'],
  },
  ARRIVAL: {
    [ROLES.GC]: ['1', '3', '5', '8B', '10', '9A-TAXI'],
    [ROLES.LC]: ['1', '3', '5', '7', '8B', '10', '9A-FUEL', '3F', '3G', '9J-ENTRY', '9J-OPTION'],
    [ROLES.AP]: ['1', '3', '5', '6', '7', '8A', '8B', '10', '9A-VECTOR', '9A-SPEED', '22', '5A', 'SREG', '9J-ENTRY', '9J-OPTION'],
    [ROLES.CTR]: ['1', '3', '5', '6', '7', '10', '9A-VECTOR', '9A-SPEED', '22', '24A', 'IFR', 'RSVC', 'SREG', '5A'],
  },
  OVERFLIGHT: {
    [ROLES.AP]: ['1', '3', '5', '7A', '8B', '9', '9A-VECTOR', '9A-SPEED', '22', '5A', 'SREG'],
    [ROLES.CTR]: ['1', '3', '5', '7A', '8B', '9', '9A-VECTOR', '9A-SPEED', '22', '24A', 'IFR', 'RSVC', 'SREG', '5A'],
  },
};

// crc-sync docs/adr/0146: a VFR strip's runway (8A) is the tower's: on the face at an airport-surface Position (the
// snapshot's `airportSurfacePositions`, data, never an id), elsewhere only once it is set.
export const VFR_RUNWAY_BLOCK = '8A';

// Grid columns a field spans. Everything else takes one.
// The route (9) is not in the grid at all: it is the face's bottom row (faceLayoutFor).
export const FIELD_SPANS = { '1': 2, '3': 2, '24A': 2, M1: 2, M3: 2, M5: 2, C1: 2, C2: 1, C24: 2 };

function _blockMapFor(stripType) {
  return (BLOCK_MAPS && BLOCK_MAPS[stripType]) || null;
}

/**
 * The fields a Strip of this strip type shows when `positionId` owns it, in render
 * order. The per-Position list if there is one, else the strip type's; either way
 * only Blocks the strip type's Block Map actually has.
 */
export function compactBlocksFor(stripType, positionId, flightData, strip = null) {
  const byRole = COMPACT_BLOCKS_BY_ROLE[stripType];
  const role = roleOf(positionId);
  let list = (byRole && role && byRole[role])
    || COMPACT_BLOCKS_BY_STRIP_TYPE[stripType] || COMPACT_BLOCKS_SHARED;
  // Hung ordnance (crc-sync's docs/adr/0069): ORDNANCE, only once it says something —
  // before the MTR group, which starts its own grid row.
  if (_ordnanceWhenSet(stripType, positionId) && isOrdnanceSet(flightData) && !list.includes('3G')) list = [...list, '3G'];
  // §9.4 (docs/adr/0062): the flight's MTR group, only when it has MTR data.
  const mtr = flightData && hasMtrData(flightData) && MTR_BLOCKS_BY_ROLE[stripType] && role
    ? MTR_BLOCKS_BY_ROLE[stripType][role] : null;
  if (mtr) list = [...list, ...mtr];
  const map = _blockMapFor(stripType);
  let out = map ? list.filter(id => Object.prototype.hasOwnProperty.call(map, id)) : list;
  out = out.filter(id => _shownWhenSet(id, stripType, positionId, flightData, strip));
  const facilityId = positionId ? facilityOfPosition(positionId) : null;
  // crc-sync docs/adr/0156: a Case I flight has no radar service: no squawk, no EAT, no assignments.
  if (strip && carrierFlightCase(strip) === 'I') out = out.filter(id => !CASE_I_HIDDEN_BLOCKS.includes(id));
  // A carrier Strip that arrived with no side number (a flight handed to the Marshal from CTR or AP) leads with its callsign
  // until the side number is typed, so a Strip is never led by an empty field.
  if (CARRIER_STRIP_TYPES.has(stripType) && !_sideNumberOf(flightData) && flightData && flightData.identity && flightData.identity.callsign) {
    out = out.map(id => (id === 'C18' ? 'C1' : id));
  }
  if (stripType === 'VFR' && !(facilityId && (getAirportSurfacePositions()[facilityId] || []).includes(positionId))
    && !(flightData && flightData.filed && flightData.filed.departureRunway)) out = out.filter(id => id !== VFR_RUNWAY_BLOCK);
  return out;
}

/**
 * The face in two parts (lane U-STRIP-FACE, SF-Q2 a): `fields`, the grid in render order, and `rows`, the Blocks drawn
 * whole as full-width rows at the bottom of the Strip (route-row.js: the route), in the same order. Together they are
 * exactly compactBlocksFor()'s list, so what is "on the face" (the expanded view's filter) does not change.
 */
export function faceLayoutFor(stripType, positionId, flightData, strip = null) {
  const all = compactBlocksFor(stripType, positionId, flightData, strip);
  const fields = all.filter(id => !isFullRowBlock(id));
  return { fields, rows: all.filter(isFullRowBlock), rowStarts: faceRowStartsFor(stripType, positionId, fields) };
}

// ── Fixed rows (human 2026-12-02) ─────────────────────────────────────────────
//
// The grid fills itself to the Strip's width (efsp-panel.css). A Position that reads its fields in a fixed order names
// the field that starts each row; the row then begins in the first column whatever the width. A start that is not on
// the face (hidden while unset) passes to the next field of its row, so a row never joins the one above.
export const FACE_ROW_STARTS_BY_ROLE = {
  DEPARTURE: { [ROLES.CD]: [['1'], ['8B', '9F', '21', '5'], ['8', '3', '14D', '7', '14E', '14A']] },
};

/** The fields of `fields` (the face's grid, in order) that start a row: the first one on the face of each named row. */
export function faceRowStartsFor(stripType, positionId, fields) {
  const role = roleOf(positionId);
  const rows = FACE_ROW_STARTS_BY_ROLE[stripType] && role ? FACE_ROW_STARTS_BY_ROLE[stripType][role] : null;
  if (!rows) return [];
  return rows.slice(1).map(row => row.find(id => fields.includes(id))).filter(Boolean);
}

// ── Fields on the face only while they say something (human 2026-12-02) ─────
//
// A field whose usual value needs nobody's attention goes on the face only once it says something else; before that it
// is one tap away in the expanded view (▼), like ORDNANCE and the MTR group (dark cockpit). `always`: the Positions that
// set the value and keep the field on their face to set it.
export const WHEN_SET_BLOCKS = {
  // The release (crc-sync docs/adr/0174): the Strip's stamp, quiet for AUTO and SELF (DES-RELEASE-2 §3.7 rows 1 and 2).
  '14A': { stripTypes: ['DEPARTURE'], always: [], isSet: (fd, strip) => releaseFieldShown(strip && strip.release) },
  // The stereo route: most flights file none. OPS files it.
  '9F': { stripTypes: ['DEPARTURE'], always: [ROLES.OPS], isSet: fd => !!(fd && fd.filed && fd.filed.stereoRouteName) },
  // The track degradation flag: NONE until a transponder or Mode C fails.
  '5A': { stripTypes: ['DEPARTURE'], always: [], isSet: fd => { const f = fd && fd.identity ? fd.identity.trackDegradationFlag : null; return !!f && f !== 'NONE'; } },
};

function _shownWhenSet(blockId, stripType, positionId, flightData, strip) {
  const rule = WHEN_SET_BLOCKS[blockId];
  if (!rule || !rule.stripTypes.includes(stripType)) return true;
  const role = roleOf(positionId);
  if (role && rule.always.includes(role)) return true;
  return rule.isSet(flightData, strip);
}

/** The Blocks a Case I carrier flight does not show (crc-sync block-map.js CARRIER_RADAR_SERVICE_BLOCKS, plus the EAT). */
export const CASE_I_HIDDEN_BLOCKS = Object.freeze(['5', '7A', '9A-VECTOR', '9A-SPEED', 'C8']);

// ── The carrier's side number (decisions.md H122, H124; crc-sync's docs/adr/0156) ──
//
// The carrier names an aircraft by its side number: a carrier Strip (CV_LAUNCH, CV_RECOVERY) is created with one and
// leads with it; the callsign is set later from the menu, if ever, and never takes its place.
const CARRIER_STRIP_TYPES = new Set(['CV_LAUNCH', 'CV_RECOVERY']);

function _sideNumberOf(flightData) {
  const c = flightData && flightData.military && flightData.military.carrier;
  return c ? String(c.sideNumber || '').trim() : '';
}

/** Is this a carrier Strip (crc-sync carrier/strip-types.js)? */
export function isCarrierStrip(strip) {
  return !!strip && CARRIER_STRIP_TYPES.has(strip.stripType);
}

/**
 * The name a view gives a flight (decisions H124: "on every carrier operation the side number is more important than the
 * callsign"): a carrier Strip's side number (the callsign while none is known), any other Strip's callsign.
 */
export function leadingFlightName(strip, flightData) {
  const callsign = (flightData && flightData.identity && flightData.identity.callsign) || '';
  if (!isCarrierStrip(strip)) return callsign;
  const side = flightData && flightData.military && flightData.military.carrier && flightData.military.carrier.sideNumber;
  return String(side || '').trim() || callsign;
}

// ── Ordnance (guide §9.5, crc-sync's docs/adr/0069) ────────────────────────
//
// A pilot reports hung ordnance to whoever they are talking to, so AP, CTR and
// every tactical Position may record it (decisions.md H55). A field on every
// Strip those Positions work would cost Strip height on every flight for a value
// that is almost always CLEAN, so — as the MTR group does (H51) — ORDNANCE goes
// on their face only while it says something other than CLEAN (S-L12). Before
// that it is one tap away in the expanded view (▼), where every Block off the
// face is. Tower keeps it on its face unconditionally (COMPACT_BLOCKS_BY_ROLE).
export const ORDNANCE_WHEN_SET = { roles: [ROLES.AP, ROLES.CTR], stripTypes: ['MISSION'] };

function _ordnanceWhenSet(stripType, positionId) {
  const role = roleOf(positionId);
  return ORDNANCE_WHEN_SET.stripTypes.includes(stripType) || (!!role && ORDNANCE_WHEN_SET.roles.includes(role));
}

/** True when the flight's ordnance state is anything but CLEAN or empty. */
export function isOrdnanceSet(flightData) {
  const state = flightData && flightData.military ? flightData.military.ordnanceState : null;
  return !!state && state !== 'CLEAN';
}

// The assigned altitude with its ⌿ (confirm vacated) beside it, by strip type: two columns, so a block (160B180) and its
// open editor sit beside the ⌿ without running over the next field (human 2026-12-02: ALT covered SPEED).
export const ALTITUDE_FIELD_SPANS = { DEPARTURE: { '21': 2 }, ARRIVAL: { '7': 2 }, OVERFLIGHT: { '7A': 2 } };

/**
 * `sideLeads` (sideNumberLeads): the side number has the callsign's slot, so it takes the callsign's width too.
 * `stripType`: the altitude field's width is per strip type (ALTITUDE_FIELD_SPANS), since a Block id means another field
 * on another strip type.
 */
export function fieldSpanFor(blockId, sideLeads = false, stripType = null) {
  if (sideLeads && blockId === 'C18') return fieldSpanFor('C1');
  if (sideLeads && blockId === 'C1') return fieldSpanFor('C18');
  const alt = stripType && ALTITUDE_FIELD_SPANS[stripType] ? ALTITUDE_FIELD_SPANS[stripType][blockId] : null;
  return alt || FIELD_SPANS[blockId] || 1;
}

// ── §9.4 Military Training Routes (crc-sync's docs/adr/0062) ───────────────
//
// Drawn only when the flight has MTR data posted — most flights never fly one,
// and a field every Strip pays for must be earned (the criterion above). The
// group starts its own grid row (efsp-panel.css, keyed on 9G-MTR, which is
// why every list begins with it), so it sits in the same columns on every MTR
// Strip of a Bay. M11's exit fix and estimate come straight after it: §9.4's
// one explicit instruction is that they are what a controller asks for by
// voice and posts. Prominence is place, never colour (docs/adr/0056).
//
// [SOURCE-DEFINED] which Positions work MTR traffic (H24 took this default):
//  - OPS files the flight: designator and entry.
//  - CD reads the designator into the clearance, nothing else.
//  - GC and LC: none — ground movement and the runway do not use MTR data.
//  - AP and CTR release the aircraft into the route and take the call on
//    exit: the whole group, M11 first. An ARRIVAL is past the route, so its
//    entry is history and stays in the expanded view.
//  - MISSION: no MTR Blocks at all. Any Position not named: the expanded view.
export const MTR_BLOCKS_BY_ROLE = {
  DEPARTURE: {
    [ROLES.OPS]: ['9G-MTR', '9G-ENTRY', '9G-TIME'],
    [ROLES.CD]:  ['9G-MTR'],
    [ROLES.AP]: ['9G-MTR', '9H-EXIT', '9H-TIME', '9H-ALT', '9G-ENTRY', '9G-TIME'],
    [ROLES.CTR]: ['9G-MTR', '9H-EXIT', '9H-TIME', '9H-ALT', '9G-ENTRY', '9G-TIME'],
  },
  ARRIVAL: {
    [ROLES.AP]: ['9G-MTR', '9H-EXIT', '9H-TIME', '9H-ALT'],
    [ROLES.CTR]: ['9G-MTR', '9H-EXIT', '9H-TIME', '9H-ALT'],
  },
  OVERFLIGHT: {
    [ROLES.AP]: ['9G-MTR', '9H-EXIT', '9H-TIME', '9H-ALT', '9G-ENTRY', '9G-TIME'],
    [ROLES.CTR]: ['9G-MTR', '9H-EXIT', '9H-TIME', '9H-ALT', '9G-ENTRY', '9G-TIME'],
  },
};

