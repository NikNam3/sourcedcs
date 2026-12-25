'use strict';

// The pattern grammar (STATE-MODEL-PLAN-S1 Task 6; docs/wip/DES-STATE-MODEL.md §5.7).
//   DOWNWIND …     a leg: enter the pattern on it (from NONE too, Ruling M8), or the next one when already in it (local)
//   #<n>           sequence number (3-8-1)
//   GA             go around                      CL   closed traffic (local)
//   R <what…>      request a report (TBL 2-3-12 RP "report immediately upon passing", RX "report crossing")
// Every kind gets `field` (questions.md Q13): a typed field word `@<field>` after the token (`DOWNWIND @LTAN`,
// runway-token.js fieldWord; STATE-MODEL-PLAN-S2 questions.md Q5), else the field of the flight's surface.runwayEnd,
// else the hat's one field (entryField); none, it goes without (ruling M10).
// #<n> takes one or two digits (a sequence of ten and more, final review 1 #9).

const { isRefusal } = require('../refusal.js');
const LEGS = require('../facts/pattern-legs.js');
const { noMoreThan, missingWord, grammarOf } = require('./words.js');
const { entryField, fieldWord, withFieldArg } = require('./runway-token.js');
const { subjectFact } = require('../read-subject.js');

/** Every pattern entry carries the typed field, else the entry's (questions.md Q13; S2 Q5). */
const withField = (parse) => (all, ctx) => {
  const fw = fieldWord(all, ctx);
  if (isRefusal(fw)) return fw;
  const entry = parse(fw.words, ctx);
  return isRefusal(entry) ? entry : withFieldArg(entry, fw.field ?? entryField(ctx));
};

/** A report belongs to no field: one is named only where there is no choice, for the runway owner's right to ask. */
function report(all, ctx) {
  const fw = fieldWord(all, ctx);
  if (isRefusal(fw)) return fw;
  const field = fw.field ?? entryField(ctx);
  return missingWord(fw.words, 1, 'what to report')
    ?? withFieldArg({ kind: 'report', args: { report: fw.words.join(' ') } }, isRefusal(field) ? null : field);
}

function leg(words, ctx) {
  const bad = noMoreThan(words, 1);
  if (bad) return bad;
  const pattern = subjectFact(ctx, 'pattern');
  return { kind: pattern && pattern.state === 'IN_PATTERN' ? 'leg' : 'enter', args: { leg: words[0] } };
}

const oneWord = (kind, args = () => ({})) => (words) => noMoreThan(words, 1) ?? { kind, args: args(words) };

module.exports = grammarOf('pattern', {
  [`^(${LEGS.join('|')})$`]: withField(leg),
  '^#\\d{1,2}$': withField(oneWord('sequence', (words) => ({ seq: Number(words[0].slice(1)) }))),
  '^GA$': withField(oneWord('goAround')),
  '^CL$': withField(oneWord('closed')),
  '^R$': report,
});
