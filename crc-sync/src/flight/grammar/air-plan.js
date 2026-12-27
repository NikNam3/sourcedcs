'use strict';

// The typed words of a ship's air plan, on the ship (facts/place/air-plan.js; short, local words):
//   WIN LAUNCH|RECOVERY|BOTH [hhmm] [<min>M] [E<n>] [T<n>]   a new window; without a time as soon as possible, `E` its event, `T` its tankers
//   CHG W<n> [hhmm] [<min>M] [T<n>]                   another start, another length, other tankers
//   CLOSE W<n> [CFM]                                  closes the open one early
//   X WIN W<n> [CFM]                                  takes one out; CFM although jets wait for it
// `hhmm` is mission time (time.js). The words behind the window's kind or number stand in any order, each once. WINDOW_WORDS is
// the one list of the words that name a window, for the suggestions.

const { refuse, isRefusal } = require('../refusal.js');
const { KINDS } = require('../ship/windows.js');
const { hhmmToMs } = require('./time.js');
const { grammarOf, missingWord, noMoreThan, extraWord } = require('./words.js');

const WINDOW_WORDS = Object.freeze({ change: 'CHG', close: 'CLOSE', cancel: 'X WIN' });

const PAST_MS = 60 * 60_000; // a little late is now; more was meant for another day
const start = (word, now) => {
  const startAt = hhmmToMs(word, now);
  if (startAt === null) return refuse('BAD_ARGS', { detail: `not a time: ${word}` });
  return now - startAt > PAST_MS ? refuse('BAD_ARGS', { detail: `${word} is over` }) : { startAt };
};
const START = [/^\d{4}$/, start];
const MINUTES = [/^\d{1,3}M$/, (word) => ({ minutes: Number(word.slice(0, -1)) })];
const EVENT = [/^E\d{1,2}$/, (word) => ({ event: Number(word.slice(1)) })];
const TANKERS = [/^T\d$/, (word) => ({ tankers: Number(word.slice(1)) })];

/** The args of `words`, each read by the one form it has; a word with no form or a form twice is refused. */
function read(words, forms, now) {
  const args = {};
  for (const word of words) {
    const form = forms.find(([re]) => re.test(word));
    const got = form ? form[1](word, now) : extraWord(word);
    if (isRefusal(got)) return got;
    if (Object.keys(got).some(k => Object.hasOwn(args, k))) return extraWord(word);
    Object.assign(args, got);
  }
  return args;
}

function add(words, ctx) {
  const missing = missingWord(words, 1, KINDS.join(', '));
  if (missing) return missing;
  if (!KINDS.includes(words[1])) return extraWord(words[1]);
  const args = read(words.slice(2), [START, MINUTES, EVENT, TANKERS], ctx.now);
  return isRefusal(args) ? args : { kind: 'add', args: { kind: words[1], ...args } };
}

function change(words, ctx) {
  const missing = missingWord(words, 1, 'window') ?? missingWord(words, 2, 'time, minutes or tankers');
  if (missing) return missing;
  const args = read(words.slice(2), [START, MINUTES, TANKERS], ctx.now);
  return isRefusal(args) ? args : { kind: 'change', args: { window: words[1], ...args } };
}

const CONFIRM = 'CFM';
const ofWindow = (kind) => (words) => {
  const wrong = missingWord(words, 1, 'window') ?? noMoreThan(words, 3) ?? (words.length === 3 && words[2] !== CONFIRM ? extraWord(words[2]) : null);
  return wrong ?? { kind, args: { window: words[1], ...(words.length === 3 ? { confirmed: true } : {}) } };
};

module.exports = { ...grammarOf('airPlan', {
  '^WIN$': add,
  '^CHG$': change,
  '^CLOSE$': ofWindow('close'),
  '^X WIN$': ofWindow('cancel'),
}), WINDOW_WORDS, CONFIRM };
