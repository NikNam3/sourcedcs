'use strict';

// The ICAO code of a DCS airfield, from the SOT's `airfields` domain (docs/wip/DES-SSOT-P05.md §5.4), whose last answer
// src/reference-reader.js keeps. Built once by the composition root (createApp) and injected; it reads the kept answer
// synchronously, and builds a theater's names again only when a new answer comes.
//
// The match is exact on the record's `dcsName` or one of its `aliases`: no case folding, no prefix match. An unknown name
// is "no ICAO", never a guess. With no answer every airfield has no ICAO (the reader logs that once); a theater the
// answer has no airfield for (DCS runs a map nobody has sent yet) gives no ICAO and logs once per process.

const log = require('./log').logger('airfields');

/** Theaters already logged as having no airfield, once per process across every index. */
const loggedMissing = new Set();
const EMPTY = Object.freeze({});

/**
 * @param {{answer?: () => object|null}} [d] `answer()` is the last `airfields/all` answer (a sot-client Known), or null
 * @returns {{ icaoFor(theater: string|null, ...names: (string|undefined)[]): string|null,
 *             namesToIcao(theater: string|null): Record<string,string> }}
 *   `namesToIcao` gives the same object while the answer is unchanged
 */
function createAirfieldIndex({ answer = () => null } = {}) {
  let source;
  /** @type {Map<string, Record<string,string>>} theater -> name -> ICAO (frozen) */
  let byTheater = new Map();

  function rebuild(known) {
    const built = new Map();
    if (!known || known.state !== 'OK' || !Array.isArray(known.value)) return built;
    for (const { record: a } of known.value) {
      if (!a || typeof a.theater !== 'string') continue;
      if (!built.has(a.theater)) built.set(a.theater, {});
      if (!a.icao) continue;
      const map = built.get(a.theater);
      for (const name of [a.dcsName, ...(a.aliases || [])]) if (typeof name === 'string') map[name] = a.icao;
    }
    for (const map of built.values()) Object.freeze(map);
    return built;
  }

  function namesToIcao(theater) {
    if (typeof theater !== 'string' || theater === '') return EMPTY;
    const known = answer();
    if (known !== source) { source = known; byTheater = rebuild(known); }
    if (!known || known.state !== 'OK') return EMPTY;
    const map = byTheater.get(theater);
    if (map) return map;
    if (!loggedMissing.has(theater)) {
      loggedMissing.add(theater);
      log.warn('the SOT has no airfield for this theater: airfields get no ICAO', { theater });
    }
    return EMPTY;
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
