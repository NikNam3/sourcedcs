'use strict';

// What no single facility file can judge (STATE-MODEL-PLAN-S2 Task 3; copied and extended from
// src/efsp/facility-files.js checkAcrossFiles and facility-schema-plans.js checkPlanFieldsAcross). Pure: load.js calls
// it on every valid file. In order:
//  - one Facility id, displayOrder and Position id per file (docs/adr/0132 §1)
//  - a Center's sector letter in one file (sector-names.js; docs/adr/0198)
//  - a field named by one file (a field's surface owners are one Facility's)
//  - a ship named by one file, and never by an airfield's name: both are places of one world
//  - a radar site id in one file
//  - a frequency owner in one file (docs/adr/0171)
//  - an outside agency never spelled like a Position of any file (route-pick's knownReceiver asks isPosition first)
//  - ADR 0175 §1 / DES-V26 §3.1: a plan field received by one file, one "*" catch-all whenever any file receives a field
//  - Q21: every towered field a file receives plans for has one posting target (posting-target.js), so posting
//    never chooses at run time (H303)
//  - ADR 0191 §1: a file that receives a field it does not tower (or "*") has one pickup target, its one AP, else (no
//    AP) its one CTR, unless it names its planPickup, so a pickup never chooses at run time either (the Q21 rule for CD, applied to the pickup)

const { ROLES } = require('./roles.js');
const { CATCH_ALL, planFieldsOf } = require('./schema-kept.js');
const { sectorLettersOf } = require('./sector-names.js');
const { postingTarget } = require('./posting-target.js');

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const refuse = (files, reason) => ({ files, reason });

/** Each value `keysOf(config)` gives is one file's: the first clash, or null. */
function unique(loaded, keysOf, label) {
  const at = new Map();
  for (const { file, config } of loaded) {
    for (const key of keysOf(config)) {
      if (at.has(key) && at.get(key) !== file) return refuse([at.get(key), file], `${label(key)} is in both ${at.get(key)} and ${file}`);
      at.set(key, file);
    }
  }
  return null;
}

function outsideNames(loaded) {
  const positionAt = new Map(loaded.flatMap(({ file, config }) => config.positions.map(p => [p, file])));
  for (const { file, config } of loaded) {
    for (const [i, r] of config.transfers.entries()) {
      if (own(r, 'outside') && positionAt.has(r.outside)) {
        return refuse([file, positionAt.get(r.outside)], `${file} transfers[${i}].outside: ${r.outside} is a Position of ${positionAt.get(r.outside)}, so FC/HO ${r.outside} names the Position`);
      }
    }
  }
  return null;
}

function planFieldsAcross(loaded) {
  const clash = unique(loaded, planFieldsOf, (f) => `planFields ${f === CATCH_ALL ? '"*"' : f}`);
  if (clash) return clash;
  const receiver = loaded.find(({ config }) => planFieldsOf(config).some(f => f !== CATCH_ALL));
  const hasCatchAll = loaded.some(({ config }) => planFieldsOf(config).includes(CATCH_ALL));
  if (receiver && !hasCatchAll) {
    const field = planFieldsOf(receiver.config).find(f => f !== CATCH_ALL);
    return refuse([receiver.file], `planFields ${field} is received by ${receiver.file}, but no facility file names "*": every field no file names needs a catch-all, or a plan could vanish (DES-V26 §3.1)`);
  }
  return null;
}

function postingTargets(loaded) {
  for (const { file, config } of loaded) {
    const received = planFieldsOf(config);
    for (const [id, field] of Object.entries(config.fields)) {
      if (field.towered !== true || !received.includes(id)) continue;
      const target = postingTarget(field.positions, p => config.positionRoles[p]);
      if (target.positionId !== null) continue;
      const { role, working } = target;
      return refuse([file], `${file} fields.${id}: plans post to the one ${ROLES.CD} working it, else to the one ${ROLES.GC}; it has ${working.length} ${role}${working.length ? ` (${working.join(', ')})` : ''} (Q21, ADR 0212)`);
    }
  }
  return null;
}

function pickupTargets(loaded) {
  for (const { file, config } of loaded) {
    const pickup = planFieldsOf(config).find(f => f === CATCH_ALL || config.fields[f]?.towered !== true);
    if (pickup === undefined || own(config, 'planPickup')) continue;
    const withRole = (role) => config.positions.filter(p => config.positionRoles[p] === role);
    const aps = withRole(ROLES.AP);
    const ctrs = withRole(ROLES.CTR);
    if (aps.length === 1 || (aps.length === 0 && ctrs.length === 1)) continue;
    const name = pickup === CATCH_ALL ? '"*"' : pickup;
    const has = aps.length ? `${aps.length} ${ROLES.AP} (${aps.join(', ')})` : `no ${ROLES.AP} and ${ctrs.length} ${ROLES.CTR}${ctrs.length ? ` (${ctrs.join(', ')})` : ''}`;
    return refuse([file], `${file} planFields ${name}: a pickup posts to the one ${ROLES.AP}, else the one ${ROLES.CTR}; it has ${has} (ADR 0191)`);
  }
  return null;
}

/**
 * @param {Array<{file: string, config: object}>} loaded  every discovered file's path and its valid config
 * @returns {{files: string[], reason: string}|null} null when the set is fine, else the files and the reason
 */
function checkAcross(loaded) {
  return unique(loaded, (c) => [c.facility], (id) => `Facility ${id}`)
    || unique(loaded, (c) => [c.displayOrder], (n) => `displayOrder ${n}`)
    || unique(loaded, (c) => c.positions, (p) => `Position ${p}`)
    || unique(loaded, sectorLettersOf, (l) => `sector letter ${l}`)
    || unique(loaded, (c) => Object.keys(c.fields), (f) => `field ${f}`)
    || unique(loaded, (c) => [...Object.keys(c.fields), ...Object.keys(c.ships ?? {})], (id) => `field or ship ${id}`)
    || flownCallsigns(loaded)
    || unique(loaded, (c) => (c.radarSites ?? []).map(s => s.id), (id) => `radar site ${id}`)
    || frequencyOwners(loaded)
    || outsideNames(loaded)
    || planFieldsAcross(loaded)
    || postingTargets(loaded)
    || pickupTargets(loaded);
}

/** A flight is found by its callsign: of two aircraft crc-sync flies with one, the second would get none. */
function flownCallsigns(loaded) {
  const at = new Map();
  for (const { file, config } of loaded) {
    for (const [ship, { tanker, rescueHelicopter }] of Object.entries(config.ships ?? {})) {
      for (const { callsign } of [...(tanker?.aircraft ?? []), ...(rescueHelicopter ? [rescueHelicopter] : [])]) {
        if (at.has(callsign)) return refuse([...new Set([at.get(callsign).file, file])], `the callsign ${callsign} is given twice: at ${at.get(callsign).ship} and ${ship}`);
        at.set(callsign, { ship, file });
      }
    }
  }
  return null;
}

function frequencyOwners(loaded) {
  const at = new Map();
  for (const { file, config } of loaded) {
    for (const owner of config.frequencyOwners || []) {
      if (at.has(owner)) return refuse([at.get(owner), file], `${owner} is in the frequencyOwners of both ${at.get(owner)} and ${file}: an owner is in one Facility at most`);
      at.set(owner, file);
    }
  }
  return null;
}

module.exports = { checkAcross };
