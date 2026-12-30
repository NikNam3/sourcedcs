'use strict';

// The places of the flight world, made from the facility directory (docs/wip/DES-STATE-MODEL.md §5.10, §6.2;
// STATE-MODEL-PLAN-S2 Task 9). One place per
//   field       id `<ICAO>` (LTAG), placeKind 'field', fact atis (its ATIS broadcast, V26-PLAN-4A)
//   runway      id `<ICAO>/<end>-<end>` (LTAG/05-23: the ends of one pavement in text order, as the directory's
//               runwayEnds answers them), placeKind 'runway', values.ends, fact runwayStatus (status belongs to the
//               pavement, questions.md Q22 of stage 1)
//   runway end  id `<ICAO>/<end>` (LTAG/05, the machines' name), placeKind 'runwayEnd', facts releaseSwitch (DES §6.2),
//               runwayUse (the runway in use, V26-PLAN-4A), and parApproach where the end has a PAR (the directory's
//               parOf, ADR 0190)
//   ship        id as the file's (CVN72), placeKind 'ship', facts airPlan, landingArea, flyingCase, delta, shipNumbers,
//               shipOrder, ownFormations, deckJets, deckCrew
//   catapult    id `<ship>/CAT<n>` (CVN72/CAT1), placeKind 'catapult', values.ship, fact catapult
// each fact at its initial (atis OFF_AIR, runwayStatus OPEN, releaseSwitch AUTO, runwayUse NONE, parApproach DEFAULTS),
// version 0. At a mission reset a fact defined `acrossReset` (atis: the letters run on, 7110.65 2-9-1; ownFormations) is kept as the old
// world had it.
// At start (merge): a place on disk the directory no longer names stops start-up ("place <id> is not in any facility
// file"); one whose kind or values differ from the directory's, or that carries a fact the directory's place does not,
// stops it too; a directory place missing on disk is made initial, and a fact of the directory's place missing on disk
// is added at its initial (a place fact added by a later build needs no migration). Airspace places come in
// stage 4 (with them the rule that a PROHIBITED area starts HOT, 14 CFR 73.83; P2 keeps it out of stage 2).

const { newPlace } = require('../../flight/record.js');
const { REGISTRY } = require('../../flight/record-shape.js');
const { initialOf } = require('../../flight/fact-kit.js');

const SHIP_FACTS = Object.freeze(['airPlan', 'landingArea', 'flyingCase', 'delta', 'shipNumbers', 'shipOrder', 'ownFormations', 'deckJets', 'deckCrew', 'deckTeams', 'deckFirst', 'deckLights']);
const CATAPULT_FACTS = Object.freeze(['catapult']);

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The place specs (newPlace's argument) the directory names, in field order. */
function placeSpecs(directory) {
  const specs = [];
  for (const field of directory.fieldIds()) {
    specs.push({ id: field, placeKind: 'field', facts: ['atis'] });
    const ends = directory.endsOfField(field);
    const runways = new Map();
    for (const end of ends) {
      const pavement = directory.runwayEnds(end);
      const id = `${field}/${pavement.map(e => e.slice(field.length + 1)).join('-')}`;
      if (!runways.has(id)) runways.set(id, pavement);
    }
    for (const [id, pavement] of runways) specs.push({ id, placeKind: 'runway', values: { ends: pavement }, facts: ['runwayStatus'] });
    for (const end of ends) specs.push({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'runwayUse', ...(directory.parOf(end) ? ['parApproach'] : [])] });
  }
  for (const ship of directory.shipIds()) {
    specs.push({ id: ship, placeKind: 'ship', facts: SHIP_FACTS });
    for (const id of directory.catapultsOf(ship)) specs.push({ id, placeKind: 'catapult', values: { ship }, facts: CATAPULT_FACTS });
  }
  return specs;
}

/**
 * @param {Record<string, object>} [previous] the old world's places (a mission reset): their `acrossReset` facts are kept
 * @returns {Record<string, object>} every directory place at its initial (a fresh world, a mission reset)
 */
function initialPlaces(directory, previous = {}) {
  return Object.fromEntries(placeSpecs(directory).map(s => {
    const place = newPlace(s);
    const old = Object.hasOwn(previous, s.id) ? previous[s.id] : null;
    for (const name of s.facts) {
      if (REGISTRY.place[name].acrossReset === true && old?.facts?.[name]) place.facts[name] = old.facts[name];
    }
    return [s.id, place];
  }));
}

/**
 * The places of the world at start: the stored ones checked against the directory, the missing ones made initial.
 * @param {Record<string, object>} stored the places read from flight-world.json (readRecord's)
 * @returns {Record<string, object> | { error: string }}
 */
function mergePlaces(stored, directory) {
  const specs = new Map(placeSpecs(directory).map(s => [s.id, s]));
  for (const id of Object.keys(stored)) if (!specs.has(id)) return { error: `place ${id} is not in any facility file` };
  const out = {};
  for (const [id, spec] of specs) {
    const made = newPlace(spec);
    const have = Object.hasOwn(stored, id) ? stored[id] : null;
    if (!have) { out[id] = made; continue; }
    if (have.placeKind !== made.placeKind || !sameJson(have.values, made.values)) {
      return { error: `place ${id} is a ${have.placeKind} ${JSON.stringify(have.values)} on disk, the facility files make it a ${made.placeKind} ${JSON.stringify(made.values)}` };
    }
    const extra = Object.keys(have.facts).find(f => !spec.facts.includes(f));
    if (extra) return { error: `place ${id} carries the fact ${extra}, which the facility files do not give it` };
    const facts = { ...have.facts };
    for (const f of spec.facts) if (!Object.hasOwn(facts, f)) facts[f] = { ...initialOf(REGISTRY.place[f]), version: 0 };
    out[id] = { ...have, facts };
  }
  return out;
}

module.exports = { placeSpecs, initialPlaces, mergePlaces };
