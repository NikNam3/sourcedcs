'use strict';

// The chocks of each jet on deck (state page C). Pure; the work on them is work.js's.
//   Chocks { state, since, job }   ON · BEING TAKEN OFF · OFF · BEING PUT ON, `job` works on them; a jet that has none in `chocks` has them on
//   chocksOf(crew, side)   Chocks · isLoose(crew, side)   they are off · chocksOffAt(crew, side)   when they are, null: nobody takes them off

const CHOCKS_MS = Object.freeze({ OFF: 15_000, ON: 25_000 });
const ON = Object.freeze({ state: 'ON', since: 0, job: null });

const chocksOf = (crew, side) => crew.chocks[side] ?? ON;
const isLoose = (crew, side) => chocksOf(crew, side).state === 'OFF';
function chocksOffAt(crew, side) {
  const { state, since } = chocksOf(crew, side);
  return state === 'OFF' ? since : state === 'BEING TAKEN OFF' ? since + CHOCKS_MS.OFF : null;
}

module.exports = { CHOCKS_MS, chocksOf, isLoose, chocksOffAt };
