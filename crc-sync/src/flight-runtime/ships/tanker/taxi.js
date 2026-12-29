'use strict';

// The recovery tanker's way to its catapult (docs/adr/0234). DCS's own tower leaves an AI aircraft made while the mission runs at "starting" for ever; told that it is
// ready, it clears it at once and the aircraft taxies, unfolds and launches by itself. The hook tells it (tools/dcs-ground/, `deckTaxi`). Asked only while the tanker may
// start (on-deck.js `mayStart`), so also while its catapult's area is clear: from here on nobody stops it.
//   use(hook)      src/ground/hook.js, once it is there
//   isDue(slot)    its engines have run long enough, and it was not asked for just now
//   canChoose()    the hook can send it to the catapult we name; else DCS chooses by its spot
//   ask(slot, no)  `no` of the catapult, or null

const SEC = 1000;
const ENGINES_MS = 180 * SEC; // how long an S-3's start takes in DCS is not measured: long enough, and short beside a launch
const AGAIN_MS = 10 * SEC;

function createTaxi({ wallClock, log }) {
  let hook = null;
  return {
    use(groundHook) { hook = groundHook; },
    isDue({ inDcs }) {
      const now = wallClock.now();
      return inDcs !== null && hook !== null && hook.canTaxi() && now - inDcs.startedAt >= ENGINES_MS && now - inDcs.askedAt >= AGAIN_MS;
    },
    canChoose: () => hook !== null && hook.canTaxi() && hook.canChooseCatapult(),
    ask({ ship, side, inDcs }, no) {
      inDcs.askedAt = wallClock.now();
      hook.letTaxi(inDcs.id, inDcs.shipId, ({ status, isTold, isChosen }) => {
        if (isTold) log.info('the recovery tanker may taxi to its catapult', { ship, side, status, catapult: isChosen ? no : 'as DCS chooses' });
      }, no === null || !this.canChoose() ? null : Number(no));
    },
  };
}

module.exports = { createTaxi };
