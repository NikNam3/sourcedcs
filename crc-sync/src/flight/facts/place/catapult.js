'use strict';

// catapult, the place fact of one catapult: may it launch (CV NATOPS 5.2; state page machine Y). SECURED or LAUNCHING, set by
// the Air Boss, one catapult at a time. It launches only in a window for a launch, with the ship STEADY; one the landing area
// crosses only while that is CLOSED (6.5), so in a window BOTH the ones clear of it launch while others land. What stands on
// it is measured, not stored here. The world shuts it when the window is over or the ship turns, an effect when the landing
// area is prepared (effects/rows-ship.js).

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { launches } = require('../../ship/windows.js');
const { openWindow, landingAreaOf } = require('../../ship/reads.js');

const no = (code, detail) => refuse(code, { detail });

/** Why the catapult may not launch as the world is, or null. */
function launchProblem(ctx) {
  const ship = ctx.lookups.shipOf(ctx.subjectId);
  const w = openWindow(ctx.world, ship);
  if (!w || !launches(w)) return no('NO_WINDOW_OPEN', 'no window for a launch is open');
  if (ctx.lookups.shipMotion(ship)?.state !== 'STEADY') return no('SHIP_NOT_STEADY', 'the ship is not steady on her course');
  if (ctx.lookups.isClearOfLandingArea(ctx.subjectId) !== true && landingAreaOf(ctx.world, ship) !== 'CLOSED') {
    return no('LANDING_AREA_IN_USE', 'the landing area crosses this catapult');
  }
  return null;
}

const launch = (fact, args, ctx) => checkArgs(args)
  ?? (fact.state === 'LAUNCHING' ? no('BAD_TRANSITION', 'it is LAUNCHING') : launchProblem(ctx) ?? { state: 'LAUNCHING', values: {} });

const secure = (fact, args) => checkArgs(args)
  ?? (fact.state === 'SECURED' ? no('BAD_TRANSITION', 'it is SECURED') : { state: 'SECURED', values: {} });

const PRIFLY = Object.freeze({ by: 'shipRole', role: ROLES.CV_PRIFLY });

module.exports = defineFact({
  name: 'catapult',
  placeKinds: ['catapult'],
  states: ['SECURED', 'LAUNCHING'],
  initial: () => ({ state: 'SECURED', values: {} }),
  transitions: { launch, secure, shut: secure },
  writers: { launch: PRIFLY, secure: PRIFLY, shut: { by: 'world' } },
  cites: { launch: 'CV NATOPS 5.2, 6.5', secure: 'CV NATOPS 5.2', shut: 'local' },
  mayStand: (next, ctx) => (next.state === 'LAUNCHING' ? launchProblem(ctx) : null),
  persist: { version: 1, check: (next) => (Object.keys(next.values).length === 0 ? null : 'catapult carries no values') },
});
