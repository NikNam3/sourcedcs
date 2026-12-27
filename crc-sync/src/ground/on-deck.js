'use strict';

// What the DCS side is to do with the jets on a ship's deck (docs/adr/0229; tools/dcs-ground/deck.lua), and what it last said of them. Part of hook.js, which asks.
//   order  { shipId, key, legs, fastMs, alongM, isHeld, up }   `alongM` only counts when the way is told, so it is no change
//   put(id, order) · drop(id)  one DCS has no more · of(id)   { key, alongM, isThere, f, r, h } or null · due() · took(due) · saw(objects) · lost() · clear()   another mission

const brief = ({ legs, alongM, up, ...rest }) => rest;

function createOnDeck() {
  const wanted = new Map(), taken = new Map(), seen = new Map();
  return {
    put(id, order) { wanted.set(id, order); },
    drop(id) { for (const known of [wanted, taken, seen]) known.delete(id); },
    of: (id) => seen.get(id) ?? null,
    isAny: () => wanted.size > 0,
    due: () => [...wanted].filter(([id, order]) => taken.get(id)?.text !== JSON.stringify(brief(order)))
      .map(([id, order]) => ({ id, ...(taken.get(id)?.key === order.key ? brief(order) : order) })),
    took(due) { for (const { id, legs, alongM, up, ...order } of due) taken.set(id, { key: order.key, text: JSON.stringify(order) }); },
    /** One the hook says nothing of, or something old, is told again. */
    saw(objects) {
      seen.clear();
      for (const o of objects) seen.set(o.id, o);
      for (const [id, { key }] of taken) if (seen.get(id)?.key !== key) taken.delete(id);
    },
    lost() { taken.clear(); seen.clear(); },
    clear() { wanted.clear(); taken.clear(); seen.clear(); },
  };
}

module.exports = { createOnDeck };
