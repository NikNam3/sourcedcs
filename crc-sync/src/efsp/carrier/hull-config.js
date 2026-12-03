'use strict';

// The carrier hulls this server knows (docs/adr/0064 B1, docs/adr/0074), each bound to its carrier Facility
// (docs/wip/DES-ROLES.md §4.3a: `facility`, required; carrier/hull-binding.js checks it against the facility files).
//
// "Hull config is not facility config" (ADR 0064): which DCS ship is the
// squadron's carrier is data about the mission, not about a Facility's Positions
// and Bays, so it ships as config/efsp-carriers.json, read ONCE at startup and
// never written by code (decisions P5). A copy in state/ overrides it, and
// CRCSYNC_EFSP_CARRIERS_PATH points a test at a temp file, like every other
// config path in this package.
//
// `{ "hulls": [ HullConfig ] }`. A hull that fails validateHullConfig (angledDeckDeg
// missing, DATA-3) is a startup error naming the file and the hull, as is an unreadable file or one with no hull (DATA-2, H88: no code copy of the CVN-72 `UNION` hull,
// decisions H13/H26, is kept). A key this build does not know, at any level (the removed hull `approach`, ADR 0116),
// is a startup error naming the file and the key path, like every strict state/ file (H127); `_comment`-style keys are free.
// Any number of hulls, one per carrier Facility (DES-ROLES §4.3a). Read by loadHulls(env) when createEfsp is built, never
// cached here: the caller holds the list (the carrier store's `hulls()`) and hands it to the pure helpers below.

const fs = require('fs');
const { readPath } = require('../../state-paths');
const { validateHullConfig, matchHullTrack } = require('./ship-state');
const { anyOf, arrayOf, checkShape } = require('../../persisted-shape');

const CARRIERS_FILE = 'efsp-carriers.json';

// Every key the file may hold (ship-state.js's HullConfig), checked on the shipped file and on a state/ copy alike.
const CARRIERS_SHAPE = {
  hulls: arrayOf({
    ...anyOf('hullId', 'label', 'angledDeckDeg', 'facility'),
    match: anyOf('unitName', 'type', 'coalition'),
  }),
};

function _checkKeys(raw, file) {
  checkShape(raw, CARRIERS_SHAPE, {
    freeUnderscore: true,
    unknownKey: (at) => new Error(`[efsp-carriers] ${file} has an unknown key "${at}" (this build's hull config has no such key; an older build's, e.g. the removed hull "approach"?): delete it`),
    arrayWhereObject: (at) => new Error(`[efsp-carriers] ${file} holds an array at "${at}", which this build keeps as an object: correct it`),
  });
}

/**
 * Every configured hull (copies), from `env`'s file (a state/ copy first, CRCSYNC_EFSP_CARRIERS_PATH for a test).
 * Throws naming the file: unreadable, no hull, an unknown key, an invalid hull, or a hull without its `facility`.
 */
function loadHulls(env = process.env) {
  const file = readPath(CARRIERS_FILE, env.CRCSYNC_EFSP_CARRIERS_PATH, env);
  let list, raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(raw.hulls)) throw new Error('no "hulls" array');
    list = raw.hulls;
  } catch (e) {
    throw new Error(`[efsp-carriers] cannot read ${file}: ${e.message}`);
  }
  _checkKeys(raw, file);
  const hulls = [];
  for (const h of list) {
    const v = validateHullConfig(h);
    if (!v.ok) throw new Error(`[efsp-carriers] ${file}: ${v.detail}`);
    if (typeof h.facility !== 'string' || !h.facility) {
      throw new Error(`[efsp-carriers] ${file}: ${h.hullId} names no "facility": every hull names the carrier Facility it is (docs/wip/DES-ROLES.md §4.3a): its facility file's "facility" key`);
    }
    if (hulls.some(x => x.hullId === h.hullId)) throw new Error(`[efsp-carriers] ${file}: hull ${h.hullId} is listed twice`);
    hulls.push(JSON.parse(JSON.stringify(h)));
  }
  if (!hulls.length) throw new Error(`[efsp-carriers] ${file} has no valid hull`);
  return hulls;
}


/** The ship a carrier radar is on: its id after the prefix (`carrier:<id>`, `cvapp:<id>`, radars.js). */
function _shipOf(radar) { const id = String(radar.id); return id.slice(id.indexOf(':') + 1); }

/**
 * Does this radar belong to this hull (one of `hullList`, the configured hulls)? The hull is the ship matchHullTrack picks (ship-state.js), so the radars and the carrier
 * panel always agree on which ship it is: by DCS unit name when the hull names one and a ship has it, else by type when exactly
 * one ship has it. `radars` is the live radar list the ships are read from (each ship's carrier radars carry `unitName`,
 * `shipType` and `coalition`); the match is made within that one list, never kept, so a re-minted track id does not matter.
 */
function radarIsHull(hullList, hullId, radar, radars, { ownCoalition = null } = {}) {
  const hull = (hullList || []).find(x => x.hullId === hullId);
  if (!hull || !radar || radar.type !== 'carrier') return false;
  const ships = new Map();
  for (const r of radars || [radar]) {
    if (!r || r.type !== 'carrier' || ships.has(_shipOf(r))) continue;
    ships.set(_shipOf(r), { id: _shipOf(r), category: 4, name: r.unitName, type: r.shipType, coalition: r.coalition });
  }
  const ship = matchHullTrack(hull, ships.values(), { ownCoalition });
  return !!ship && ship.id === _shipOf(radar);
}

function _key(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }

/**
 * Which configured hull does a USMTF location (an ATO's DEPLOC/ARRLOC text) name?
 * A hull is named by its DCS unit name (UNION), its id (CVN-72), its label or its type (CVN_72),
 * on its own or as one word of the text ("USS UNION"); case, spaces, hyphens and underscores do
 * not matter. An airfield code never matches. `hullList` is the configured hulls (the pure ATO module is handed
 * them, docs/adr/0109). Returns a copy or null.
 */
function hullForLocation(text, hullList) {
  const list = hullList || [];
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return null;
  const words = new Set([_key(raw), ...raw.split(/[\s,;/]+/).map(_key).filter(Boolean)]);
  for (const h of list) {
    const keys = [h.hullId, h.label, h.match && h.match.unitName, h.match && h.match.type].map(_key).filter(Boolean);
    if (keys.some((k) => words.has(k))) return JSON.parse(JSON.stringify(h));
  }
  return null;
}

/** The code a hull goes by in the traffic count and on an ATO line: its DCS unit name, else its id. */
function hullCode(hull) { return hull ? String((hull.match && hull.match.unitName) || hull.hullId).toUpperCase() : null; }

module.exports = { loadHulls, radarIsHull, hullForLocation, hullCode };
