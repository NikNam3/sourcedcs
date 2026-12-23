'use strict';

// The control fact's typed tokens (STATE-MODEL-PLAN-S1 Task 7; DES §5.2 control; questions.md Q18):
//   HO <POS|agency> [@<FIX>|@<alt>|@<hhmm>] [NR] [SFA|GA]   handoff offer, its trigger, not released, the route's when
//   PU                                                      pickup (local, H213)

const { grammarOf, single } = require('./words.js');
const { receiverWord, optionWords } = require('./handoff-words.js');

function ho(words, ctx) {
  const to = receiverWord(words[1], ctx);
  if (to.refusal) return to;
  const opt = optionWords(words.slice(2), ctx, { at: true, nr: true, when: true });
  if (opt.refusal) return opt;
  const { at, ...rest } = opt;
  return { kind: 'offer', args: { to: to.position ?? to.outside, ...(at ? { trigger: at } : {}), ...rest } };
}

module.exports = grammarOf('control', {
  '^HO$': ho,
  '^PU$': single('take'),
});
