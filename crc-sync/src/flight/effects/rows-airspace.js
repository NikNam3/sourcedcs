'use strict';

// Effect rows of the permission to enter an airspace (docs/wip/DES-AIRSPACE.md §3.3). Only the flight's own controller gives it
// an altitude or takes back "remain outside"; from the using or the controlling agency it is a permission, not a clearance.
//   34  the altitude said with it is assigned, as the altitude alone is
//   35  it lifts "remain outside" (3-1-13, 7-8-4)

const { flightOf, factOf, relationChange, controllerHat, input, row } = require('./kit.js');
const { instructs } = require('../writer-control.js');

/** The flight the change lets enter, when the flight's own controller said so; else null. */
function clearedBy(c, world) {
  const hat = relationChange(c, 'airspaceEntry', ['grant', 'regrant']) ? controllerHat(c) : null;
  return hat !== null && instructs(flightOf(world, c.subjectId), hat) ? c.subjectId : null;
}

module.exports = [
  row('34', '4-5-7 (maintain, maintain block); DES-AIRSPACE §3.3', (c, world) => {
    const id = clearedBy(c, world);
    if (id === null || c.args.level === undefined) return [];
    const { lo, hi } = c.args.level;
    return [lo === hi ? input(id, 'vertical', 'maintain', { alt: lo }) : input(id, 'vertical', 'block', { lo, hi })];
  }),

  row('35', '7-9-2; 3-1-13, 7-8-4', (c, world) => {
    const id = clearedBy(c, world);
    return id !== null && factOf(world, id, 'vfrService')?.values.remainOutside ? [input(id, 'vfrService', 'mayEnter')] : [];
  }),
];
