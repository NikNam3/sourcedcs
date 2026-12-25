'use strict';

// The frequency fact's typed tokens (STATE-MODEL-PLAN-S1 Task 7; questions.md Q18; H214):
//   [FC] <POS|ADV|agency> [@<FIX>|@<hhmm>|@<alt>] [SFA|GA]   contact (2-1-17); ADV = the advisory frequency; the
//                                                            receiver alone says it, FC where it means something else too
//   MON <POS|agency>                                        monitor (2-1-17 e)
//   CI                                                      check-in confirmed (local, DES §5.8); of a flight nobody sent here
//                                                            (a cold call), it is on this frequency now
// The receiver is kept as typed (upper case), a sector's number as its Position id (sector-word.js). Along a route the
// engine makes the entry the handoff offer (H214).

const { grammarOf, single } = require('./words.js');
const { subjectFlight: flightOf } = require('../read-subject.js');
const { receiverWord, optionWords, receivers } = require('./handoff-words.js');

function fc(words, ctx) {
  const to = receiverWord(words[1], ctx, { advisory: true });
  if (to.refusal) return to;
  const opt = optionWords(words.slice(2), ctx, { at: true, when: true });
  if (opt.refusal) return opt;
  return { kind: 'send', args: { ...to, mode: 'CONTACT', ...opt } };
}

function mon(words, ctx) {
  const to = receiverWord(words[1], ctx);
  if (to.refusal) return to;
  const opt = optionWords(words.slice(2), ctx, {});
  if (opt.refusal) return opt;
  return { kind: 'send', args: { ...to, mode: 'MONITOR' } };
}

const confirm = single('confirm');
function checkIn(words, ctx) {
  const frequency = flightOf(ctx)?.facts.frequency;
  const isSentHere = !frequency || frequency.state === 'SENT' || frequency.state === 'LOST' || frequency.values.position === ctx.hat;
  return words.length > 1 || isSentHere || !ctx.hat ? confirm(words, ctx) : { kind: 'send', args: { position: ctx.hat, mode: 'STAYS' } };
}

module.exports = grammarOf('frequency', {
  '^FC$': fc,
  '^MON$': mon,
  '^CI$': checkIn,
}, { verb: 'FC', knows: (word, ctx) => receivers(ctx).includes(word), listed: receivers });
