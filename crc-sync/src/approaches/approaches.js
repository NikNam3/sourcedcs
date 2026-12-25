'use strict';

// The approaches crc-sync knows (docs/adr/0216): the SOT's approaches.published, followed with sim/collection-follower.js and
// kept in memory as flight/approach-procedure.js's procedures. With no answer there is none, never a guess; an answer the
// sot-client marks `old` still serves. A record that does not lead to its runway end, or that the end's `approaches` in the
// facility file do not list, is logged once and not used.
//   start(sot) / stop()          follow, stop following (app/sot-collections.js's followers)
//   procedureOf(type, end)       the procedure of a cleared approach (`TAC`, `LTAG/23`), or null. LOC is the ILS chart's without
//                                the glideslope, or a chart of its own. A chart's letter (`TAC-Z`) is not typed: it is taken
//                                while it is the end's only one of that type

const { followCollection } = require('../sim/collection-follower');
const { procedureFrom } = require('../flight/approach-procedure.js');

const DOMAIN = 'approaches';
const ITEM = 'published';

/** `LTAG/23/TAC-Z` as `{ end: 'LTAG/23', type: 'TAC' }`. */
function partsOf(key) {
  const [field, runway, name] = key.split('/');
  return { end: `${field}/${runway}`, type: name.split('-')[0] };
}

/**
 * @param {object} d
 * @param {{ endGeometry(end), approachesOf(end) }} d.directory facility/directory.js
 * @param {{ warn }} d.log
 */
function createApproaches({ directory, log }) {
  let follower = null;
  let procedures = new Map(); // `<end> <type>` -> Procedure, null where the end has more than one of the type
  let said = null;

  /** The procedures of one record: an ILS chart gives the localizer's too. */
  function proceduresOf({ key, record }) {
    const { end, type } = partsOf(key);
    const geometry = directory.endGeometry(end);
    if (!geometry) return { problem: 'no facility file has its runway end' };
    if (!directory.approachesOf(end).includes(type)) return { problem: `the facility file lists no ${type} for ${end}` };
    const own = procedureFrom(record, geometry, { end, type });
    return own.problem ? own : { made: type === 'ILS' ? [own, { ...own, type: 'LOC', hasGlideslope: false }] : [own] };
  }

  function read(known) {
    const rows = known.state === 'OK' ? known.value : [];
    const now = JSON.stringify(rows);
    if (now === said) return;
    said = now;
    procedures = new Map();
    for (const row of rows) {
      const { made = [], problem } = proceduresOf(row);
      if (problem) log.warn('an approach is not used', { approach: row.key, problem });
      for (const p of made) {
        const name = `${p.end} ${p.type}`;
        procedures.set(name, procedures.has(name) ? null : p);
      }
    }
  }

  return {
    start(sot) { follower = followCollection({ sot, domain: DOMAIN, item: ITEM, onAnswer: read }); },
    stop() { follower?.stop(); follower = null; procedures = new Map(); said = null; },
    procedureOf: (type, end) => procedures.get(`${end} ${type}`) ?? null,
  };
}

module.exports = { createApproaches };
