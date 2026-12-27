'use strict';

// The display objects on a ship's deck in a fake DCS (src/flight-runtime/ships/deck/dcs-deck-lua.js): it reads the texts crc-sync sends.
//   const deck = createFakeDeck()   deck.objects  Map name -> { f, r, h, shown } · deck.lifts [[no, isDown], …] · deck.orders [text, …]
//   deck.why      set: every order is refused with it · deck.bad  Set of DCS objects it does not know: what else an order puts is there, the order is refused · deck.hasMod  the mod for the elevators
//   deck.wing     Map side -> object id (0: still to come) of the jets that are aircraft of the mission · deck.started  Set of those told to start
//   evalLua(lua)  the answer, or null: not one of its texts

function createFakeDeck() {
  const deck = { objects: new Map(), lifts: [], orders: [], why: null, hasMod: true, bad: new Set(), wing: new Map(), started: new Set() };
  const quoted = (list) => [...list.matchAll(/"([^"]*)"/g)].map(m => m[1]);
  function work(lua) {
    for (const name of quoted(/ipairs\(\{([^\n]*?)\}\) do away\(n\)/.exec(lua)[1])) deck.objects.delete(name);
    let isBad = false;
    for (const m of lua.matchAll(/\{"([^"]*)","([^"]*)","(\d+)",([-\d.]+),([-\d.]+),([-\d.]+),"\w+"\}/g)) if (deck.bad.has(m[2])) isBad = true; else deck.objects.set(m[1], { shown: m[2], f: Number(m[4]), r: Number(m[5]), h: Number(m[6]) });
    return isBad ? { ok: false, why: 'unknown type' } : { ok: true };
  }
  function look(lua) {
    const prefix = /local n0="([^"]*)"/.exec(lua)[1];
    return { ok: true, jets: Object.fromEntries([...deck.objects].filter(([n]) => n.startsWith(prefix)).map(([n, { f, r, h }]) => [n, [f, r, h]])), shipId: 900,
      wing: Object.fromEntries(deck.wing), isMoreToCome: [...deck.wing.values()].includes(0) };
  }
  function start(lua) {
    for (const name of quoted(/ipairs\(\{([^\n]*?)\}\) do local g=/.exec(lua)[1])) deck.started.add(name.split('-').at(-1));
    return { ok: true };
  }
  function lift(lua) {
    if (!deck.hasMod) return { ok: false, why: 'NO_MOD' };
    const [, no, isDown] = /queueNative,u,(\d+),(true|false),0/.exec(lua);
    deck.lifts.push([no, isDown === 'true']);
    return { ok: true };
  }
  deck.evalLua = (lua) => {
    const [, kind] = /^-- deck (work|look|lift|start) /.exec(lua) ?? [];
    if (!kind) return null;
    deck.orders.push(kind);
    return deck.why ? { ok: false, why: deck.why } : { work, look, lift, start }[kind](lua);
  };
  return deck;
}

module.exports = { createFakeDeck };
