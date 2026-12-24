'use strict';

// The words after FC / MON / HO (STATE-MODEL-PLAN-S1 Task 7; questions.md Q5, Q18): the receiver, then options in any
// order, each at most once: `@<FIX>|@<hhmm>|@<alt>` (time.js atWord), `NR` (not released, HO only), `SFA` / `GA` (the
// route's `when`). The receiver passes when it is a Position or an outside agency a route from the hat names; a sector of
// the hat's own Center may be its number alone (sector-word.js); `ADV` is the field's advisory frequency (outside
// 'ADVISORY'), where the caller allows it.

const { refuse } = require('../refusal.js');
const { atWord } = require('./time.js');
const { ROLES } = require('../../facility/roles.js');
const { positionWord } = require('./sector-word.js');
const { knownReceiver, WHEN_WORDS } = require('../route-pick.js');

const ADVISORY = 'ADVISORY';
const ADV = 'ADV';

/** Every receiver the hat can name: the Positions, the agencies its routes name, the advisory frequency. */
function receivers({ lookups, hat }) {
  const positions = Object.values(ROLES).flatMap(role => lookups.positionsWithRole(role));
  const agencies = hat ? lookups.routes(hat).map(r => r.outside).filter(Boolean) : [];
  return [...new Set([...positions, ...agencies, ADV])];
}

/**
 * @param {string|undefined} word
 * @param {object} ctx
 * @param {{ advisory?: boolean }} [allow]
 * @returns {{ position: string } | { outside: string } | { refusal }}
 */
function receiverWord(word, ctx, { advisory = false } = {}) {
  if (!word) return refuse('BAD_ARGS', { detail: 'no receiver' });
  if (advisory && word === ADV) return { outside: ADVISORY };
  return knownReceiver(ctx.lookups, ctx.hat, positionWord(word, ctx)) ?? refuse('UNKNOWN_POSITION', { detail: word });
}

/**
 * The options after the receiver.
 * @param {string[]} words the option words
 * @param {object} ctx
 * @param {{ at?: boolean, nr?: boolean, when?: boolean }} allow
 * @returns {{ at?: object, released?: false, when?: string } | { refusal }}
 */
function optionWords(words, ctx, allow) {
  const out = {};
  for (const w of words) {
    let key;
    let value;
    if (allow.at && w.startsWith('@')) {
      key = 'at';
      value = atWord(w, ctx.lookups, ctx.now);
      if (value.refusal) return value;
    } else if (allow.nr && w === 'NR') [key, value] = ['released', false];
    else if (allow.when && Object.hasOwn(WHEN_WORDS, w)) [key, value] = ['when', WHEN_WORDS[w]];
    else return refuse('BAD_ARGS', { detail: `unexpected ${w}` });
    if (Object.hasOwn(out, key)) return refuse('BAD_ARGS', { detail: `${w}: ${key} given twice` });
    out[key] = value;
  }
  return out;
}

module.exports = { receivers, receiverWord, optionWords, WHEN_WORDS, ADVISORY };
