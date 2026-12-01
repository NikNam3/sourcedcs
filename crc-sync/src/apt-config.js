'use strict';

// Per-airport ATIS operating config: runway, info letter,
// and manually-entered wx (visibility + up to 3 cloud layers). Used to live
// entirely in crc-desktop's per-client localStorage (settings.aprtAtisFreq /
// settings.aprtManualWx) — or, for runway/info letter, nowhere persisted at
// all, just live DOM state lost whenever the panel's element got torn down.
// That meant one controller's ATIS setup for an airport was invisible to
// everyone else, and a second controller listening on the same frequency
// could easily be reading a stale runway. Now squadron-wide and
// server-authoritative — editable
// live from any connected client (ws-hub.js's 'aptConfigSet' message) and
// persisted so it survives a crc-sync restart.
//
// The ATIS frequencies (`freq`, and the VHF `vhfFreq`) are no longer kept here: they are SOT records
// (atis-frequencies.js, docs/wip/DES-SSOT-P05-FREQ.md §5.4). The file stays forgiving: a stored `freq` or `vhfFreq` is
// dropped when it is read, with one warning per load, and a patch carrying one sets nothing of it.

const fs = require('fs');
const { statePaths, ensureDirFor } = require('./state-paths');
const log = require('./log').logger('apt-config');

const KEY_MAX_LEN   = 40; // airport ICAO/name — generous, these are always short
const RWY_MAX_LEN   = 4;
const INFO_MAX_LEN  = 1;
const VIS_MAX_LEN   = 8;
const COVER_MAX_LEN = 4;
const BASE_MAX_LEN  = 8;
const MAX_CLOUD_LAYERS = 3;
const MAX_AIRPORTS     = 500; // no DCS theater has anywhere near this many airports

function _clean(v, maxLen) {
  return typeof v === 'string' ? v.slice(0, maxLen) : '';
}

const DROPPED_FIELDS = Object.freeze(['freq', 'vhfFreq']);

/** Drops the fields that moved to the SOT from every entry; returns the airports that had one. */
function _dropMovedFields(byAirport) {
  const had = [];
  for (const [key, entry] of Object.entries(byAirport)) {
    if (!entry || typeof entry !== 'object' || !DROPPED_FIELDS.some(f => f in entry)) continue;
    for (const f of DROPPED_FIELDS) delete entry[f];
    had.push(key);
  }
  return had;
}

function _cleanClouds(clouds) {
  if (!Array.isArray(clouds)) return null;
  return clouds.slice(0, MAX_CLOUD_LAYERS).map(c => ({
    cover: _clean(c && c.cover, COVER_MAX_LEN),
    base:  _clean(c && c.base,  BASE_MAX_LEN),
  }));
}

// Deep copy (not just { ...byAirport }) — each entry has a nested manualWx
// object, and setAptConfig always replaces entries wholesale rather than
// mutating in place, so a shallow copy's nested objects would still alias
// the live store and let a caller corrupt it by mutating what looks like a
// returned snapshot.
/**
 * The per-airport ATIS config, read now from `env`'s path (the composition root builds one and hands it to the hub).
 * @param {{env?: NodeJS.ProcessEnv}} [deps]
 */
function createAptConfig({ env = process.env } = {}) {
  // Overridable so tests can exercise the mutate/persist path against a temp file instead of the real squadron-wide config.
  const { read: APT_CONFIG_READ_PATH, write: APT_CONFIG_PATH } =
    statePaths('apt-config.json', env.CRCSYNC_APT_CONFIG_PATH, env);

  let byAirport = {};
  try {
    byAirport = JSON.parse(fs.readFileSync(APT_CONFIG_READ_PATH, 'utf8'));
  } catch (e) {
    log.warn('failed to load config/apt-config.json, starting empty', { error: e.message });
  }
  if (!byAirport || typeof byAirport !== 'object' || Array.isArray(byAirport)) byAirport = {};
  const moved = _dropMovedFields(byAirport);
  if (moved.length) {
    log.warn(`apt-config.json: ignored the ATIS frequencies of ${moved.join(', ')}; they are SOT records now (<ICAO>/ATIS, <ICAO>/ATIS-VHF)`, { path: APT_CONFIG_READ_PATH });
  }

  function _persist() {
    try {
      ensureDirFor(APT_CONFIG_PATH);
      fs.writeFileSync(APT_CONFIG_PATH, JSON.stringify(byAirport, null, 2));
    } catch (e) {
      log.warn('failed to persist config/apt-config.json', { error: e.message });
    }
  }

  function getAptConfig() {
    return JSON.parse(JSON.stringify(byAirport));
  }

  // Merges whichever fields are present in `patch` onto the existing entry
  // for `key` (creating one if this is the first edit) — a partial patch, not
  // a full replace, so e.g. a runway-only edit never clobbers that airport's
  // already-saved manual wx. manualWx itself is patched the same way (vis and
  // clouds independently), for the same reason.
  // Returns true if `key` was valid and something was actually applied
  // (caller broadcasts only then).
  function setAptConfig(key, patch) {
    const cleanKey = _clean(key, KEY_MAX_LEN);
    if (!cleanKey || !patch || typeof patch !== 'object') return false;
    if (!byAirport[cleanKey] && Object.keys(byAirport).length >= MAX_AIRPORTS) return false;

    const existing = byAirport[cleanKey] || { rwy: '', info: '', manualWx: { vis: '', clouds: [] } };
    const next = { ...existing, manualWx: { ...existing.manualWx } };
    let changed = false;

    if (typeof patch.rwy  === 'string') { next.rwy  = _clean(patch.rwy,  RWY_MAX_LEN);  changed = true; }
    if (typeof patch.info === 'string') { next.info = _clean(patch.info, INFO_MAX_LEN); changed = true; }
    if (patch.manualWx && typeof patch.manualWx === 'object') {
      if (typeof patch.manualWx.vis === 'string') { next.manualWx.vis = _clean(patch.manualWx.vis, VIS_MAX_LEN); changed = true; }
      const clouds = _cleanClouds(patch.manualWx.clouds);
      if (clouds) { next.manualWx.clouds = clouds; changed = true; }
    }
    if (!changed) return false;

    byAirport[cleanKey] = next;
    _persist();
    return true;
  }

  return { getAptConfig, setAptConfig };
}

module.exports = { createAptConfig };
