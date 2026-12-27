'use strict';

// Due regard, a fact of a flight (JO 7110.65 1-2-1; state page machine U; docs/adr/0220): the pilot of a State aircraft has said that he keeps
// his own distance from everybody. That it is a State aircraft is his word: a visitor's record often does not say. Then separation.js answers DUE_REGARD and the conflict alert leaves him out (alerts/inhibits.js).
// `declare` is what his controller records before he leaves the frequency. Not over land, nor over the territorial sea (12 NM). Where the coast is
// not known it is recorded all the same: `isCoastKnown` false, and the answer says so (wire/entry-notes.js).
// In the air only. `resume` by hand, with the landing, or by a new clearance to a flight with radar contact (effects/rows-due-regard.js).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { GROUND } = require('./surface-values.js');
const { keysProblem, numberOrNull, firstProblem } = require('./values-check.js');

const TERRITORIAL_NM = 12;
const WITH_ATC = Object.freeze({ since: null, isCoastKnown: null });

function declare(fact, args, ctx) {
  const bad = checkArgs(args);
  if (bad) return bad;
  if (GROUND.includes(ctx.world.flights[ctx.subjectId]?.facts.surface.state)) return refuse('BAD_TRANSITION', { detail: 'he is on the ground' });
  if (fact.state === 'DUE_REGARD') return refuse('BAD_TRANSITION', { detail: 'he proceeds with due regard' });
  const at = ctx.lookups.track(ctx.subjectId);
  const coast = at ? ctx.lookups.coastNm(at.lat, at.lon) : null;
  if (coast !== null && coast < TERRITORIAL_NM) return refuse('NEAR_COAST', { detail: `${Math.floor(coast)} NM from the coast` });
  return { state: 'DUE_REGARD', values: { since: ctx.now, isCoastKnown: coast !== null } };
}

function resume(fact, args) {
  const bad = checkArgs(args);
  if (bad) return bad;
  return fact.state === 'WITH_ATC' ? refuse('BAD_TRANSITION', { detail: 'he is with ATC' }) : { state: 'WITH_ATC', values: WITH_ATC };
}

module.exports = defineFact({
  name: 'dueRegard',
  states: ['WITH_ATC', 'DUE_REGARD'],
  initial: () => ({ state: 'WITH_ATC', values: WITH_ATC }),
  transitions: { declare, resume },
  writers: { declare: { by: 'controlHolder' }, resume: { by: 'controlHolder' } },
  cites: { declare: '1-2-1', resume: '1-2-1' },
  pilot: { declare: 'CANNOT', resume: 'NOTHING' },
  persist: {
    version: 1,
    check({ state, values: v }) {
      const isDue = state === 'DUE_REGARD';
      return firstProblem(keysProblem(v, ['since', 'isCoastKnown']), numberOrNull('since', v.since),
        (v.since !== null) === isDue && (typeof v.isCoastKnown === 'boolean') === isDue ? null : `dueRegard ${state} with other values`);
    },
  },
});
