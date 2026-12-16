'use strict';

// The area-first words (docs/wip/DES-AIRSPACE.md §3.5), read into a wish; resolve.js finds the booking it is about.
//   <CODE> HOT [<block>] [COLD @<time>]
//   <CODE> COLD [<block>] [@<time>]
//   <CODE> <block>                          a block is one word: 050B150, GND-050

const { readBlock, bandFt } = require('./limits.js');
const { hhmmToMs } = require('../flight/grammar/time.js');
const { no, isNo } = require('./refusal.js');

const BLOCK_LIKE = /^(\d{3}B\d{3}|(GND|SFC|FL\d{3}|\d{3,5})-(UNL|FL\d{3}|\d{3,5}))$/;

/** The next word when it looks like a block: `{ block }`, or {} when it is another word. */
function takeBlock(words, transitionAltFt) {
  if (words.length === 0 || !BLOCK_LIKE.test(words[0])) return {};
  const block = readBlock(words.shift(), transitionAltFt);
  return isNo(block) ? block : { block };
}

/** `@2015` as `{ untilMs }`, a mission time after `now`. */
function takeTime(words, now) {
  const word = words.shift().slice(1);
  const untilMs = hhmmToMs(word, now);
  return untilMs !== null && untilMs > now ? { untilMs } : no('BAD_TIME', { detail: word });
}

/** The time behind COLD, which HOT needs one for. */
function endOf(words, now, needed) {
  if (words[0]?.startsWith('@')) return takeTime(words, now);
  return needed && words.length === 0 ? no('BAD_TIME', { detail: 'no time' }) : {};
}

/**
 * @param {string} text
 * @param {{ areas: { get(id) }, now: number, transitionAltFt: number|null }} ctx `now` mission ms
 * @returns {{ area, hot?: true, cold?: true, block?: { floor, ceiling }, untilMs?: number } | Refusal} `untilMs` mission ms
 */
function readAreaLine(text, { areas, now, transitionAltFt }) {
  const [code = '', ...words] = text.trim().toUpperCase().split(/\s+/);
  const area = areas.get(code);
  if (!area) return no('UNKNOWN_AIRSPACE', { detail: code });
  const verb = ['HOT', 'COLD'].includes(words[0]) ? words.shift().toLowerCase() : null;
  const block = takeBlock(words, transitionAltFt);
  if (isNo(block)) return block;
  if (verb === null && !block.block) return no('BAD_WORD', { detail: words[0] ?? code });
  const closes = verb === 'hot' && words[0] === 'COLD';
  if (closes) words.shift();
  const until = verb === 'cold' || closes ? endOf(words, now, closes) : {};
  if (isNo(until)) return until;
  if (words.length > 0) return no('BAD_WORD', { detail: words[0] });
  return { area, ...(verb ? { [verb]: true } : {}), ...block, ...until };
}

/** A block as it is typed behind an area: `050B150`, `GND-120`. */
function blockWord(block) {
  const { lo, hi } = bandFt(block);
  const hundreds = (ft) => String(Math.round(ft / 100)).padStart(3, '0');
  if (block.floor && lo > 0 && Number.isFinite(hi)) return `${hundreds(lo)}B${hundreds(hi)}`;
  return `${lo > 0 ? hundreds(lo) : 'GND'}-${Number.isFinite(hi) ? hundreds(hi) : 'UNL'}`;
}

module.exports = { readAreaLine, blockWord };
