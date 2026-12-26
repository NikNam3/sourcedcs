'use strict';

// The runway in use from the mission's wind (V26-PLAN-4A, ADR 0189; the old H22 for the new model): once a mission, a
// field none of whose ends was set gets the end into the wind, with its parallels (flight/suggest/into-wind.js) through runwayUse's world
// `fromWind` kind, each used as the facility file's `windUse` says (one parallel landing, the other departing). "Not set this mission" is every end's runwayUse at version 0: a mission reset starts the places at
// their initial (store/reset.js), and a crc-sync restart keeps the versions, so the tower's choice is never overwritten.
// A field without wind (no sim.weather for the mission) waits. The flight runtime's 1 Hz tick runs it; it is a scan of
// the fields' ends, and a refused input (an end whose runway is closed, say) is warned once (world-inputs.js).

const { endsIntoWind } = require('../flight/suggest/into-wind.js');
const { createWorldApplier } = require('./world-inputs.js');

const unset = (world, end) => world.places[end]?.facts?.runwayUse?.version === 0;

/**
 * The world inputs for every field whose ends are all unset (see the head), fields in directory order.
 * @param {object} world
 * @param {object} directory the facility directory: fieldIds, endsOfField, endGeometry, calmWindEnd, windUseOf
 * @param {(field: string) => { fromDegTrue: number, speedKt: number }|null} windOf the field's wind, true
 */
function fromWindInputs(world, directory, windOf) {
  const inputs = [];
  for (const field of directory.fieldIds()) {
    const ends = directory.endsOfField(field);
    if (ends.length === 0 || !ends.every(end => unset(world, end))) continue;
    const wind = windOf(field);
    if (!wind) continue;
    const into = endsIntoWind({ ends: ends.map(e => ({ end: e, headingTrue: directory.endGeometry(e).headingTrue })),
      windFromTrue: wind.fromDegTrue, speedKt: wind.speedKt, calmWindEnd: directory.calmWindEnd(field) });
    for (const end of into) inputs.push({ source: 'world', subjectId: end, fact: 'runwayUse', kind: 'fromWind', args: { use: directory.windUseOf(end) } });
  }
  return inputs;
}

/**
 * @param {{ store: { world: () => object, apply: Function }, directory: object, windOf: Function, log: { warn } }} d
 * @returns {{ run: () => void }}
 */
function createRunwayFromWind({ store, directory, windOf, log }) {
  const applier = createWorldApplier({ apply: (input) => store.apply(input), log, what: 'runway in use from the wind' });
  return { run: () => { applier.run(fromWindInputs(store.world(), directory, windOf)); } };
}

module.exports = { fromWindInputs, createRunwayFromWind };
