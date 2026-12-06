'use strict';

// The pattern grammar (STATE-MODEL-PLAN-S1 Task 6; docs/wip/DES-STATE-MODEL.md §5.7).
//   PAT <leg>      enter the pattern on that leg, or the next leg when already in it (local)
//   #<n>           sequence number (3-8-1)
//   GA             go around                      CL   closed traffic (local)
//   RP|RX <what…>  request a report (TBL 2-3-12 RP "report immediately upon passing", RX "report crossing")
// Every kind gets `field` (questions.md Q13): the field of the flight's surface.runwayEnd, else the hat's one field
// (runway-token.js entryField). The leg is checked by the transition.

const { refuse, isRefusal } = require('../refusal.js');
const { extraWord, missingWord, tokenKey } = require('./parse-words.js');
const { entryField } = require('./runway-token.js');
const { subjectFact } = require('../read-subject.js');

const TOKENS = { pat: '^PAT$', sequence: '^#\\d$', goAround: '^GA$', closed: '^CL$', report: '^(RP|RX)$' };

function parse(words, ctx) {
  const key = tokenKey(TOKENS, words[0]);
  if (key === null) return refuse('UNKNOWN_TOKEN', { detail: words[0] });
  let entry;
  if (key === 'pat') {
    const bad = missingWord(words, 1, 'leg') || extraWord(words, 2);
    if (bad) return bad;
    const pattern = subjectFact(ctx, 'pattern');
    entry = { kind: pattern && pattern.state === 'IN_PATTERN' ? 'leg' : 'enter', args: { leg: words[1] } };
  } else if (key === 'report') {
    const bad = missingWord(words, 1, 'what to report');
    if (bad) return bad;
    entry = { kind: 'report', args: { report: words.join(' ') } };
  } else {
    const bad = extraWord(words, 1);
    if (bad) return bad;
    entry = { kind: key, args: key === 'sequence' ? { seq: Number(words[0].slice(1)) } : {} };
  }
  const field = entryField(ctx);
  return isRefusal(field) ? field : { kind: entry.kind, args: { ...entry.args, field } };
}

module.exports = { fact: 'pattern', tokens: Object.values(TOKENS), parse };
