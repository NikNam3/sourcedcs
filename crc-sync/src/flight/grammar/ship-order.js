'use strict';

// The typed words of who steers a ship and how her escorts stand, on the ship (facts/place/ship-order.js; short, local words):
//   HELM 020/18 · HELM 020 · HELM /18 [CFM]   by hand: course true, knots; CFM although the deck is open
//   X HELM                                    the planner steers again
//   FORM COLUMN                               a formation, the file's or a saved one
//   STN DDG1 325/5.9 [DDG2 180/5 …]           stations of escorts, all of them or none: right of the course for flying, NM
//   GUARD DDG1 · X GUARD                      the plane guard

const { grammarOf, single, missingWord, noMoreThan, extraWord } = require('./words.js');
const { CONFIRM } = require('./air-plan.js');

const ORDER = /^(\d{3})?(?:\/(\d{1,2}))?$/;
const STATION = /^(\d{3})\/(\d{1,2}(?:\.\d)?)$/;

function helm(words) {
  const wrong = missingWord(words, 1, 'course/knots') ?? noMoreThan(words, 3) ?? (words.length === 3 && words[2] !== CONFIRM ? extraWord(words[2]) : null);
  if (wrong) return wrong;
  const [, course, kt] = ORDER.exec(words[1]) ?? [];
  if (course === undefined && kt === undefined) return extraWord(words[1]);
  return { kind: 'take', args: { ...(course === undefined ? {} : { courseDeg: Number(course) }), ...(kt === undefined ? {} : { kt: Number(kt) }), ...(words.length === 3 ? { confirmed: true } : {}) } };
}

function station(words) {
  const stations = {};
  for (let i = 1; i === 1 || i < words.length; i += 2) {
    const wrong = missingWord(words, i, 'escort') ?? missingWord(words, i + 1, 'bearing/NM');
    if (wrong) return wrong;
    const [, deg, nm] = STATION.exec(words[i + 1]) ?? [];
    if (deg === undefined) return extraWord(words[i + 1]);
    if (Object.hasOwn(stations, words[i])) return extraWord(words[i]);
    stations[words[i]] = [Number(deg) % 360, Number(nm)];
  }
  return { kind: 'stations', args: { stations } };
}

const named = (kind, key, what) => (words) => missingWord(words, 1, what) ?? noMoreThan(words, 2) ?? { kind, args: { [key]: words[1] } };

module.exports = { ...grammarOf('shipOrder', { '^HELM$': helm, '^X HELM$': single('release'), '^FORM$': named('form', 'name', 'formation'), '^STN$': station,
  '^GUARD$': named('guard', 'escort', 'escort'), '^X GUARD$': single('guard', { escort: null }) }), named };
