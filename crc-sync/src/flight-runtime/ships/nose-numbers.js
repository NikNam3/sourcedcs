'use strict';

// The number on the nose of each aircraft a player can take, by its name in DCS: the mission's `onboard_num` (docs/adr/0231). DCS tells it of no unit,
// so the mission is asked once, and again until it answers or has not answered TRIES times. An aircraft that is not in the mission (a dynamic slot) has none.
//   tick()        the ticker `ships` · reset()  another mission
//   of(name) -> { side: 'ddd'|null, isUnread }   isUnread: the mission has not answered yet

const RETRY_MS = 15_000;
const TRIES = 4;
const NUMBER = /^\d{3}$/;

const LUA = `local out = {}
for _, side in pairs(env.mission.coalition) do for _, country in pairs(side.country or {}) do for _, kind in ipairs({ 'plane', 'helicopter' }) do
  for _, group in pairs((country[kind] or {}).group or {}) do for _, unit in pairs(group.units or {}) do
    if unit.skill == 'Client' or unit.skill == 'Player' then out[env.getValueDictByKey(unit.name)] = tostring(unit.onboard_num or '') end
  end end
end end end
return net.lua2json({ ok = true, numbers = out })`;

/** @param {{ orders: { canAsk, ask }, wallClock: { now() }, hasShips: boolean }} d */
function createNoseNumbers({ orders, wallClock, hasShips }) {
  let numbers, tries, nextAt, turn;
  const reset = () => { numbers = null; tries = 0; nextAt = -Infinity; turn = {}; };
  reset();
  const isUnread = () => hasShips && numbers === null && tries < TRIES;

  return {
    reset,
    tick() {
      if (!isUnread() || wallClock.now() < nextAt) return;
      const mine = turn;
      const isSent = orders.ask('the nose numbers of the mission', LUA, (ok, answer) => { if (turn !== mine) return; if (ok) numbers = answer.numbers ?? {}; else tries += 1; }, { isPatient: true });
      if (isSent) nextAt = wallClock.now() + RETRY_MS;
    },
    of(name) {
      const number = numbers !== null && name !== null && Object.hasOwn(numbers, name) ? numbers[name] : null;
      return { side: NUMBER.test(number ?? '') ? number : null, isUnread: isUnread() };
    },
  };
}

module.exports = { createNoseNumbers };
