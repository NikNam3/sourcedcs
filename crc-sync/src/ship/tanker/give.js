'use strict';

// What the tanker can give, and how long a jet still needs to the deck. Pure; pounds, NM, knots.
//   giveOf(fuelLb, landsInMin)          what is left over the way home, burnt until it lands, down to the hundred
//   isLow(fuelLb)                       it has no more than it needs to get home
//   minutesToDeck({ rangeNm, kt, shipKt }) -> minutes      a jet on its approach: at its own speed until 10 NM, slow from there, after a ship that sails on

const { TANKER } = require('./tuning.js');

const giveOf = (fuelLb, landsInMin) => Math.max(0, Math.floor((fuelLb - TANKER.homeLb - TANKER.burnLbPerH * Math.max(0, landsInMin) / 60) / 100) * 100);
const isLow = (fuelLb) => fuelLb <= TANKER.homeLb;

function minutesToDeck({ rangeNm, kt, shipKt }) {
  const { slowNm, slowKt, farKt: [least, most] } = TANKER.approach;
  const far = Math.max(0, rangeNm - slowNm) / (Math.max(least, Math.min(most, kt)) - shipKt);
  return 60 * (far + Math.min(rangeNm, slowNm) / (slowKt - shipKt));
}

module.exports = { giveOf, isLow, minutesToDeck };
