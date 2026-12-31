'use strict';

// Places for cold jets that somebody drew (plans/*.js, `packs[..].rows`): where a deck has them for what it is set for, nobody parks anywhere else. Pure.
//   rowsOf(plan, setFor)                [{ type, f, r, h, rank }] the first one first; [] none are drawn
//   isInRow(plan, setFor, p)            p { f, r, h } is one of them, or as good as; true where none are drawn
//   keptForOthers(deck, setFor, type)   p => whether that place is kept for another type: there are enough of those to fill all of theirs
//   shutsDeeper(deck, side, to)         a jet put there would stand before a place of a lower rank that one which waits has still to get to

const G = require('./geometry.js');

const AS_GOOD_M = 1.5, AS_GOOD_DEG = 12;
const BEFORE_M = 34; // who is farther away from a place stands before nobody there

const known = new WeakMap(); // plan -> setFor -> rows
function rowsOf(plan, setFor) {
  if (!known.has(plan)) known.set(plan, {});
  return known.get(plan)[setFor] ??= plan.packs[setFor].flatMap(({ rows = [] }) => rows).map(([type, f, r, h, rank]) => ({ type, f, r, h, rank }));
}

const turned = (a, b) => Math.abs((((a - b + 540) % 360) + 360) % 360 - 180);
const isAt = (row, p) => G.gap(p, row) < AS_GOOD_M && turned(p.h, row.h) < AS_GOOD_DEG;
const isInRow = (plan, setFor, p) => { const rows = rowsOf(plan, setFor); return !rows.length || rows.some(row => isAt(row, p)); };

function keptForOthers({ plan, jets }, setFor, type) {
  const rows = rowsOf(plan, setFor), isThere = (j) => !['OUT', 'LOST'].includes(j.state) && j.mark !== 'DOWN';
  const kept = rows.filter(row => row.type !== type && Object.values(jets).filter(j => j.type === row.type && isThere(j)).length >= rows.filter(o => o.type === row.type).length);
  return (p) => kept.some(row => row.f === p.f && row.r === p.r);
}

function shutsDeeper({ plan, setFor, jets }, side, to) {
  const rows = rowsOf(plan, setFor), mine = rows.find(row => isAt(row, to));
  if (!mine) return false;
  const others = Object.entries(jets).filter(([s, j]) => s !== side && !j.isBelow && ['STANDING', 'TOWED'].includes(j.state)).map(([, j]) => j);
  const isFilled = (row) => others.some(j => (j.state === 'TOWED' ? j.to && isAt(row, j.to) : j.queue === null && isAt(row, j.at))), isWanted = (row) => others.some(j => j.queue !== null && !j.isByHand && j.type === row.type);
  return rows.some(row => row.rank < mine.rank && G.gap(row, to) < BEFORE_M && !isFilled(row) && isWanted(row));
}

module.exports = { rowsOf, isInRow, keptForOthers, shutsDeeper };
