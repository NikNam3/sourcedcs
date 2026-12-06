'use strict';

// The pattern grammar (STATE-MODEL-PLAN-S1 Task 6; docs/wip/DES-STATE-MODEL.md §5.7).
//   PAT <leg>      enter the pattern on that leg (from NONE too, Ruling M8), or the next leg when already in it (local)
//   #<n>           sequence number (3-8-1)
//   GA             go around                      CL   closed traffic (local)
//   RP|RX <what…>  request a report (TBL 2-3-12 RP "report immediately upon passing", RX "report crossing")
// Every kind gets `field` (questions.md Q13): the field of the flight's surface.runwayEnd, else the hat's one field
// (runway-token.js entryField). The leg is checked by the transition.

const { isRefusal } = require('../refusal.js');
const { noMoreThan, missingWord, grammarOf } = require('./words.js');
const { entryField } = require('./runway-token.js');
const { subjectFact } = require('../read-subject.js');

/** Every pattern entry carries the entry's field (questions.md Q13). */
const withField = (parse) => (words, ctx) => {
  const entry = parse(words, ctx);
  if (isRefusal(entry)) return entry;
  const field = entryField(ctx);
  return isRefusal(field) ? field : { kind: entry.kind, args: { ...entry.args, field } };
};

function pat(words, ctx) {
  const bad = missingWord(words, 1, 'leg') ?? noMoreThan(words, 2);
  if (bad) return bad;
  const pattern = subjectFact(ctx, 'pattern');
  return { kind: pattern && pattern.state === 'IN_PATTERN' ? 'leg' : 'enter', args: { leg: words[1] } };
}

const oneWord = (kind, args = () => ({})) => (words) => noMoreThan(words, 1) ?? { kind, args: args(words) };

module.exports = grammarOf('pattern', {
  '^PAT$': withField(pat),
  '^#\\d$': withField(oneWord('sequence', (words) => ({ seq: Number(words[0].slice(1)) }))),
  '^GA$': withField(oneWord('goAround')),
  '^CL$': withField(oneWord('closed')),
  '^(RP|RX)$': withField((words) => missingWord(words, 1, 'what to report') ?? { kind: 'report', args: { report: words.join(' ') } }),
});
