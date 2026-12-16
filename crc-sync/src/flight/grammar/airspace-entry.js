'use strict';

// ENT, the typed permission to enter an airspace (docs/wip/DES-AIRSPACE.md §3.3, H295).
//   ENT <AIRSPACE> [<alt>|<lo>B<hi>]   it may enter; from the control holder the altitude is assigned with it
//   ENT B …                            the map's Class B airspace, when there is one
//   X ENT [<AIRSPACE>|B]               taken back; the airspace picks among several
// Of two hot blocks the typed altitude picks, else the assigned one, else the flight's own; when none does it is asked.
// An altitude in no hot block is AIRSPACE_COLD, which a line never reads as the next action (line/split.js).

const { refuse, isRefusal } = require('../refusal.js');
const { subjectFact, subjectTrack } = require('../read-subject.js');
const { fits, cold, entryProblem, entriesOf } = require('../airspace-reads.js');
const { altWord, extraWord, missingWord, noMoreThan } = require('./words.js');

const CLASS_B = 'B';
const RELATION = 'airspaceEntry';

/** `210` or `160B250`, or null. */
function levelOf(word) {
  const block = /^(\d{3})B(\d{3})$/.exec(word);
  if (block) return { lo: Number(block[1]), hi: Number(block[2]) };
  const alt = altWord(word);
  return alt === null ? null : { lo: alt, hi: alt };
}

const threeDigits = (n) => String(n).padStart(3, '0');
const asWord = ({ lo, hi }) => `${threeDigits(lo)}B${threeDigits(hi)}`;

/** The airspace a word names: `{ area }` or a refusal. */
function airspaceNamed(word, { lookups }, flightRules) {
  if (word !== CLASS_B) {
    const area = lookups.airspace(word);
    return area ? { area } : refuse('UNKNOWN_AIRSPACE', { detail: word });
  }
  const ids = lookups.classB();
  if (ids.length === 0) return refuse('UNKNOWN_AIRSPACE', { detail: word });
  const area = lookups.airspace(ids[0]);
  return entryProblem(area, flightRules) ?? (ids.length > 1 ? refuse('CHOOSE', { detail: word, candidates: ids }) : { area });
}

/** The altitude the flight has: assigned, else flown; null when neither is known. */
function ownLevel(ctx) {
  const { alt = null, lo = null, hi = null } = subjectFact(ctx, 'vertical')?.values ?? {};
  if (lo !== null) return { lo, hi };
  if (alt !== null) return { lo: alt, hi: alt };
  const ft = subjectTrack(ctx)?.altFt;
  return Number.isFinite(ft) ? { lo: ft / 100, hi: ft / 100 } : null;
}

/** The hot block meant: its booking's id, or a refusal. */
function bookingFor(area, level, ctx) {
  if (area.hot.length === 0) return cold(area);
  const wanted = level ?? ownLevel(ctx);
  const block = wanted && area.hot.find(h => fits(wanted, h));
  if (block) return block.bookingId;
  if (level) return cold(area);
  return area.hot.length === 1 ? area.hot[0].bookingId : refuse('CHOOSE', { detail: area.id, candidates: area.hot.map(asWord) });
}

function may(words, ctx) {
  const missing = missingWord(words, 1, 'airspace');
  if (missing) return missing;
  const rules = subjectFact(ctx, 'rules')?.state;
  const named = airspaceNamed(words[1], ctx, rules);
  if (isRefusal(named)) return named;
  const { area } = named;
  const level = words[2] === undefined ? null : levelOf(words[2]);
  if (words[2] !== undefined && level === null) return extraWord(words[2]);
  const none = entryProblem(area, rules);
  if (none) return none;
  const bookingId = area.rule === 'BLOCK' ? bookingFor(area, level, ctx) : null;
  if (isRefusal(bookingId)) return bookingId;
  const extra = noMoreThan(words, 3);
  if (extra) return extra;
  const args = { bookingId, ...(level ? { level } : {}) };
  const had = entriesOf(ctx.world, ctx.subjectId).find(e => e.airspaceId === area.id);
  return had ? { relation: RELATION, relationId: had.relation.id, kind: 'regrant', args }
    : { relation: RELATION, kind: 'grant', args: { airspace: area.id, ...args } };
}

function mayNot(words, ctx) {
  const extra = noMoreThan(words, 2);
  if (extra) return extra;
  const own = entriesOf(ctx.world, ctx.subjectId);
  const said = words[1] === CLASS_B ? ctx.lookups.classB() : words.slice(1);
  const meant = words.length === 1 ? own : own.filter(e => said.includes(e.airspaceId));
  if (meant.length === 0) return refuse('BAD_TRANSITION', { detail: `no permission${words[1] ? ` for ${words[1]}` : ''}` });
  if (meant.length > 1) return refuse('CHOOSE', { candidates: meant.map(e => e.airspaceId).sort() });
  return { relation: RELATION, relationId: meant[0].relation.id, kind: 'end', args: { reason: 'TAKEN_BACK' } };
}

module.exports = {
  name: RELATION,
  tokens: ['^ENT$', '^X ENT$'],
  parse: (words, ctx) => {
    const up = words.map(w => String(w).toUpperCase());
    return up[0] === 'ENT' ? may(up, ctx) : mayNot(up, ctx);
  },
};
