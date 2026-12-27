'use strict';

// Effect rows of due regard (facts/due-regard.js; JO 7110.65 1-2-1).
//   49  he proceeds with due regard: radar service is terminated, where he had it (he leaves the frequency)
//   50  a controller who has radar contact with him gives him a clearance: he is with ATC again
//   51  he has landed: he is with ATC again

const { stateOf, factChange, controllerHat, input, row } = require('./kit.js');

const CLEARANCES = Object.freeze(['clearance', 'vertical', 'lateral', 'speed']);

module.exports = [
  row('49', '1-2-1, 5-1-9', (c, world) => (factChange(c, 'dueRegard', ['declare']) && ['IDENTIFIED', 'CONTACT_LOST'].includes(stateOf(world, c.subjectId, 'radarId'))
    ? [input(c.subjectId, 'radarId', 'terminate')] : [])),
  row('50', '1-2-1', (c, world) => (CLEARANCES.includes(c.fact) && controllerHat(c) !== null && stateOf(world, c.subjectId, 'dueRegard') === 'DUE_REGARD'
    && stateOf(world, c.subjectId, 'radarId') === 'IDENTIFIED' ? [input(c.subjectId, 'dueRegard', 'resume')] : [])),
  row('51', 'local', (c, world) => (factChange(c, 'surface', ['landed']) && stateOf(world, c.subjectId, 'dueRegard') === 'DUE_REGARD' ? [input(c.subjectId, 'dueRegard', 'resume')] : [])),
];
