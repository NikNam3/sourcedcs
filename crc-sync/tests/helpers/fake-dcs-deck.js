'use strict';

// The display objects on a ship's deck in a fake DCS (src/flight-runtime/ships/deck/dcs-deck-lua.js): it reads the texts crc-sync sends.
//   const deck = createFakeDeck()   deck.objects  Map name -> { f, r, h, shown } · deck.lifts [[no, isDown], …] · deck.orders [text, …]
//   deck.why      set: every order is refused with it · deck.hasMod  the mod for the elevators
//   evalLua(lua)  the answer, or null: not one of its texts

function createFakeDeck() {
  const deck = { objects: new Map(), lifts: [], orders: [], why: null, hasMod: true };
  const quoted = (list) => [...list.matchAll(/"([^"]*)"/g)].map(m => m[1]);
  function work(lua) {
    for (const name of quoted(/ipairs\(\{([^\n]*?)\}\) do away\(n\)/.exec(lua)[1])) deck.objects.delete(name);
    for (const m of lua.matchAll(/\{"([^"]*)","([^"]*)","(\d+)",([-\d.]+),([-\d.]+),([-\d.]+)\}/g)) deck.objects.set(m[1], { shown: m[2], f: Number(m[4]), r: Number(m[5]), h: Number(m[6]) });
    return { ok: true };
  }
  function look(lua) {
    const prefix = /local n0="([^"]*)"/.exec(lua)[1];
    return { ok: true, jets: Object.fromEntries([...deck.objects].filter(([n]) => n.startsWith(prefix)).map(([n, { f, r, h }]) => [n, [f, r, h]])) };
  }
  function lift(lua) {
    if (!deck.hasMod) return { ok: false, why: 'NO_MOD' };
    const [, no, isDown] = /queueNative,u,(\d+),(true|false),0/.exec(lua);
    deck.lifts.push([no, isDown === 'true']);
    return { ok: true };
  }
  deck.evalLua = (lua) => {
    const [, kind] = /^-- deck (work|look|lift) /.exec(lua) ?? [];
    if (!kind) return null;
    deck.orders.push(kind);
    return deck.why ? { ok: false, why: deck.why } : { work, look, lift }[kind](lua);
  };
  return deck;
}

module.exports = { createFakeDeck };
