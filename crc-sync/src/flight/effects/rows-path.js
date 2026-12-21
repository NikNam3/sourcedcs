'use strict';

// Effect rows on the flight path: headings off a SID and the speed a new clearance cancels (docs/wip/DES-STATE-MODEL.md
// §5.3; STATE-MODEL-PLAN-S1 Task 13; questions.md Q8).

const { factOf, factChange, input, row } = require('./kit.js');
const { RADAR_APPROACHES } = require('../facts/lateral-args.js');

const known = (x) => x !== null && x !== undefined;

module.exports = [
  // 4-3-2 c 1 (a): a vector off a SID cancels it, and "IFR aircraft must be assigned an altitude": the altitude typed
  // with the heading, else (on a SID, CLIMB_VIA) the via clearance's top altitude (Q8; lateral cancelSid keeps the
  // vector). An altitude typed with a heading is assigned whether or not a SID was flown (it is the instruction's).
  row('1', '4-3-2 c 1 (a)', (c, world) => {
    if (!factChange(c, 'lateral', ['heading', 'runwayHeading'])) return [];
    const out = [];
    const onSid = known(c.to.values.sid);
    if (onSid) out.push(input(c.subjectId, 'lateral', 'cancelSid'));
    const vertical = factOf(world, c.subjectId, 'vertical');
    const viaTop = onSid && vertical && vertical.state === 'CLIMB_VIA' ? vertical.values.alt : null;
    const alt = c.args.alt ?? viaTop;
    if (known(alt)) out.push(input(c.subjectId, 'vertical', 'maintain', { alt }));
    return out;
  }),

  // 5-7-1 d: an approach clearance or a climb/descend via cancels an assigned speed unless the speed is restated. A radar
  // approach (PA, SA) is announced, not cleared (5-9-4 c, 5-10-2 b 1): the final controller keeps the speed it assigned.
  row('2', '5-7-1 d', (c, world) => {
    const approach = factChange(c, 'lateral', ['approach']) && !RADAR_APPROACHES.includes(c.args.type);
    const cancels = approach || factChange(c, 'vertical', ['climbVia', 'descendVia']);
    if (!cancels || c.args.speedRestated === true) return [];
    return factOf(world, c.subjectId, 'speed')?.state === 'ASSIGNED' ? [input(c.subjectId, 'speed', 'clear')] : [];
  }),
];
