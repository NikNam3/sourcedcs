'use strict';

// What a typed line means (STATE-MODEL-PLAN-S3 Task 9). Pure: the strips, the valid words and the server's word patterns
// come in, a plain answer goes out. In this order: a runway of the header with a word behind it goes to that place; an
// airspace's name with a word behind it is a line about that area, and alone it asks for nothing; a word the selected strip knows is an entry on it; a callsign (whole, its start, or letters and number as in V11 for
// VIPER11) selects its strip, with an entry behind it enters there; anything else is the server's to judge on the
// selected strip. Never a first match: several flights, or two fields with the same runway, are a choice.

import { wordNote } from './word-notes.js';

/** A word with more endings than this is shown once until it is typed. */
const ENDINGS_SHOWN = 2;
/** So many letters are looked for in what the words mean too. */
const MEANING_FROM = 3;

/** As the server reads it: upper case, single spaces. A last space stays, it says the word is finished. */
export const normal = (text) => text.toUpperCase().replace(/\s+/g, ' ').replace(/^ /, '');
/** The word that says what an entry is: the first, or `X` with the word it cancels, as the server reads it. */
export const headOf = (text) => /^(X )?[^ ]*/.exec(text)[0];

const matching = (tokens, word) => tokens.some(t => new RegExp(t).test(word));

/** The strips whose callsign `word` may mean, the whole callsign before any other. */
export function stripsNamed(word, strips) {
  if (word.length < 2 || !/[A-Z]/.test(word)) return [];
  const whole = strips.filter(s => s.callsign === word);
  if (whole.length > 0) return whole;
  const short = /^([A-Z]+)(\d+)$/.exec(word);
  return strips.filter(({ callsign: c }) => c.startsWith(word) || (short && c.startsWith(short[1]) && c.endsWith(short[2])));
}

/** One flight on several of this session's lists: the strip of the hat that holds it, else one that is not dimmed. */
const ofOneFlight = (strips) => strips.find(s => s.mine) ?? strips.find(s => !s.dimmed) ?? strips[0];

function placeLine(head, rest, runways) {
  const bare = (r) => r.id.slice(r.id.indexOf('/') + 1);
  const named = runways.filter(r => r.id === head || bare(r) === head);
  if (named.length === 0 || !rest) return null;
  if (named.length > 1) return { kind: 'choose', entries: named.map(r => `${r.id} ${rest}`) };
  const [{ id, subjects }] = named;
  return { kind: 'place', placeId: subjects.find(s => matching(s.tokens, headOf(rest)))?.id ?? id, text: rest };
}

const areaLine = (text, head, rest, isArea) => (!isArea(head) ? null : rest ? { kind: 'area', text } : { kind: 'none' });

function callsignLine(head, rest, strips) {
  const named = stripsNamed(head, strips);
  if (named.length === 0) return null;
  if (new Set(named.map(s => s.id)).size > 1) return { kind: 'choose', strips: named, ...(rest ? { text: rest } : {}) };
  const strip = ofOneFlight(named);
  return rest ? { kind: 'entry', strip, text: rest } : { kind: 'select', strip };
}

/**
 * @param {string} typed
 * @param {object} q
 * @param {{ id, hat, callsign, mine, dimmed }[]} q.strips as the panel shows them
 * @param {object|null} q.selected one of them
 * @param {{ text: string }[]} q.words valid now on the selected strip
 * @param {string[]} q.tokens the patterns of every word that strip knows (the server's `options`)
 * @param {{ id: string, subjects: { id: string, tokens: string[] }[] }[]} q.runways the header's runway ends
 * @param {(word: string) => boolean} q.isArea is this an airspace's name?
 * @returns {{ kind: 'select', strip } | { kind: 'entry', strip, text } | { kind: 'place', placeId, text } | { kind: 'area', text }
 *   | { kind: 'choose', strips?, text?, entries? } | { kind: 'none' }}
 */
export function readLine(typed, { strips, selected, words, tokens, runways, isArea }) {
  const text = normal(typed).trim();
  if (!text) return { kind: 'none' };
  const head = headOf(text);
  const rest = text.slice(head.length + 1);
  const apart = placeLine(head, rest, runways) ?? areaLine(text, head, rest, isArea);
  if (apart) return apart;
  const here = selected ? { kind: 'entry', strip: selected, text } : { kind: 'none' };
  if (selected && (matching(tokens, head) || words.some(w => headOf(w.text) === head))) return here;
  return callsignLine(head, rest, strips) ?? here;
}

/** The words with more than ENDINGS_SHOWN endings as one open word each. */
function folded(words) {
  const endings = new Map();
  for (const { text } of words) if (text.trim().includes(' ')) endings.set(headOf(text), (endings.get(headOf(text)) ?? 0) + 1);
  const seen = new Set();
  return words.flatMap(w => {
    const head = headOf(w.text);
    if (!((endings.get(head) ?? 0) > ENDINGS_SHOWN)) return [w];
    if (seen.has(head)) return [];
    seen.add(head);
    return [{ text: `${head} `, open: true, fact: w.fact }];
  });
}

/** The words that mean what is typed (`mis` is the start of a word of `missed approach`), unless it is a word itself. */
function meaning(text, words) {
  const said = text.trim();
  if (said.length < MEANING_FROM || words.some(w => headOf(w.text) === headOf(said))) return [];
  return words.filter(w => ` ${wordNote(w.text, w).toUpperCase()}`.includes(` ${said}`));
}

/**
 * The valid words that go on from what is typed, behind them those that mean it.
 * @param {boolean} [all] nothing typed offers every word, not none
 */
export function matchWords(typed, words, all = false) {
  const text = normal(typed);
  if (!text) return all ? folded(words) : [];
  const on = words.filter(w => w.text.startsWith(text) && w.text !== text);
  const meant = folded(meaning(text, words).filter(w => !on.includes(w) && w.text !== text));
  return [...(text === headOf(text) && text !== 'X ' ? folded(on) : on), ...meant];
}

/** The parts of the valid words that stand behind what `text` starts with, each with the rest of `text`. */
const partsBehind = (text, parts) => parts.filter(p => text.startsWith(p.before)).map(p => ({ ...p, rest: text.slice(p.before.length) }));

/**
 * matchWords() for a line of several actions: the words that go on from its last action, then those of the next one.
 * @param {{ before: string, words: object[] }[]} parts the server's (flight-ws.js askWords)
 * @returns {object[]} the words, each with the text `before` it in the line
 */
export function matchLine(typed, parts) {
  const out = [];
  for (const { before, rest, words } of partsBehind(normal(typed), parts)) {
    for (const w of matchWords(rest, words)) if (!out.some(o => o.before + o.text === before + w.text)) out.push({ ...w, before });
  }
  return out;
}

/** A bare word with exactly one closed ending takes it: `TO` holding short of 05 is `TO 05`. What X cancels is always said. */
export function completeWord(text, words) {
  if (text === 'X' || words.some(w => w.text === text && !w.open)) return text;
  const on = words.filter(w => !w.open && w.text.startsWith(`${text} `));
  return on.length === 1 ? on[0].text : text;
}

/** completeWord() for the last word of a line of several actions. */
export function completeLine(text, parts) {
  const whole = partsBehind(text, parts).map(({ before, rest, words }) => before + completeWord(rest, words));
  return whole.find(t => t !== text) ?? text;
}
