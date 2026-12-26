'use strict';

// The typed words of a ship aircraft's launch, on the ship aircraft (facts/ship-aircraft/launch.js; short, local words).
//   LIST · X LIST            on the launch list, off it          EVT 4 · ORD 3 · CAT 2   its event, its place, its catapult
//   HOLD · X HOLD            the others go first                 UP · DOWN               up and ready; broken
//   TAXI                     told to taxi to its catapult        POPEYE · ONTOP · KILO   what the pilot reports

const { grammarOf, single, withNumber } = require('./words.js');
const { isRefusal } = require('../refusal.js');

const catapultNumber = withNumber('plan', 'catapult');

/** `CAT 2`: the catapult of the ship it stands on. */
function catapult(words, ctx) {
  const got = catapultNumber(words, ctx);
  return isRefusal(got) ? got : { kind: 'plan', args: { catapult: `${ctx.world.shipAircraft[ctx.subjectId].ship}/CAT${got.args.catapult}` } };
}

module.exports = grammarOf('launch', {
  '^LIST$': single('list'),
  '^X LIST$': single('delist'),
  '^EVT$': withNumber('plan', 'event'),
  '^ORD$': withNumber('plan', 'order'),
  '^CAT$': catapult,
  '^HOLD$': single('hold'),
  '^X HOLD$': single('release'),
  '^UP$': single('ready'),
  '^DOWN$': single('down'),
  '^TAXI$': single('tell'),
  '^POPEYE$': single('popeye'),
  '^ONTOP$': single('onTop'),
  '^KILO$': single('kilo'),
});
