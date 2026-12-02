'use strict';

// Which destinations are "a field we run" (docs/adr/0111 §3, H114). Pure: it reads nothing at require time. The caller
// passes what the Facilities and the carrier config already say, so a Facility added later (Konya, Akrotiri) makes its
// field ours with no change here. A typed airfield name becomes its ICAO code through the current theater's names
// (the SOT's airfields answer, src/airfields.js), read at call time so a mission on another map uses its own.

/**
 * @param {object} deps
 * @param {() => string[]} deps.airportIcaos the ICAO codes the Facility configs name (`runwayStatus.airportIcao`)
 * @param {() => string[]} deps.hullIds the carrier hull ids (config/efsp-carriers.json)
 * @param {() => Record<string,string>} [deps.icaoByName] the current theater's airfield names to ICAO (src/airfields.js
 *   `namesToIcao`); the same object while the theater is unchanged, so the upper-cased copy is rebuilt only when it changes
 * @returns {(text:string) => {kind:'FIELD'|'CARRIER'|'OTHER', code:string}}
 */
function createDivertDestinations({ airportIcaos, hullIds, icaoByName = () => ({}) }) {
  let source = null;
  let byName = new Map();
  function namesNow() {
    const names = icaoByName() || {};
    if (names !== source) {
      source = names;
      byName = new Map(Object.entries(names).map(([name, icao]) => [name.trim().toUpperCase(), String(icao).toUpperCase()]));
    }
    return byName;
  }
  return function classify(text) {
    const typed = String(text == null ? '' : text).trim().toUpperCase();
    if (typed === '') return { kind: 'OTHER', code: '' };
    const hulls = hullIds().map(h => String(h).toUpperCase());
    if (hulls.includes(typed)) return { kind: 'CARRIER', code: typed }; // not a Position id: the destination kind (a hull)
    const code = namesNow().get(typed) || typed;
    const fields = airportIcaos().map(c => String(c).toUpperCase());
    if (fields.includes(code)) return { kind: 'FIELD', code };
    return { kind: 'OTHER', code: typed };
  };
}

module.exports = { createDivertDestinations };
