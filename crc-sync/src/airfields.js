'use strict';

// The ICAO code of a DCS airfield, from refdata/airfields/<theater>.json (docs/wip/DES-SSOT.md). Built once by the
// composition root (createApp) and injected; it reads nothing until a theater is first asked for, then keeps it.
//
// The match is exact on the file's `dcsName` or one of its `aliases`: no case folding, no prefix match. An unknown name
// is "no ICAO", never a guess. A theater with no file (DCS runs a map refdata has not imported yet) gives no ICAO and
// logs once per process; a file that exists but cannot be read is an error naming it (refdata.js).

const fs = require('fs');
const path = require('path');
const { refdataDir, readRefdata } = require('./refdata');
const log = require('./log').logger('airfields');

/** Theaters already logged as having no file, once per process across every index. */
const loggedMissing = new Set();

/** A theater name DCS gave that can be a file name (no separator, no `..`). */
const PLAIN_NAME = /^[A-Za-z0-9_-]+$/;

/**
 * @param {NodeJS.ProcessEnv} env the injected environment (CRCSYNC_REFDATA_DIR, REFDATA_DIR)
 * @returns {{ icaoFor(theater: string|null, ...names: (string|undefined)[]): string|null,
 *             namesToIcao(theater: string|null): Record<string,string> }}
 */
function createAirfieldIndex(env) {
  /** @type {Map<string, Record<string,string>>} theater -> name -> ICAO (frozen) */
  const byTheater = new Map();
  const EMPTY = Object.freeze({});

  function namesToIcao(theater) {
    if (typeof theater !== 'string' || !PLAIN_NAME.test(theater)) return EMPTY;
    if (byTheater.has(theater)) return byTheater.get(theater);
    const rel = path.join('airfields', `${theater}.json`);
    if (!fs.existsSync(path.resolve(refdataDir(env), rel))) {
      if (!loggedMissing.has(theater)) {
        loggedMissing.add(theater);
        log.warn('no refdata airfield file for this theater — airfields get no ICAO', { theater });
      }
      byTheater.set(theater, EMPTY);
      return EMPTY;
    }
    const map = {};
    for (const a of readRefdata(rel, env).airfields) {
      if (!a.icao) continue;
      for (const name of [a.dcsName, ...(a.aliases || [])]) map[name] = a.icao;
    }
    Object.freeze(map);
    byTheater.set(theater, map);
    return map;
  }

  function icaoFor(theater, ...names) {
    const map = namesToIcao(theater);
    for (const name of names) {
      if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(map, name)) return map[name];
    }
    return null;
  }

  return { icaoFor, namesToIcao };
}

module.exports = { createAirfieldIndex };
