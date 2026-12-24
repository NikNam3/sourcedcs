'use strict';

// Panels that may be open several times, each with a view of its own (the maps, the PAR): their ids and their numbers. The first keeps the
// plain id, so a layout from when there was one still finds it. Pure, and a leaf.

/** `par`, `par-2`, `par-3` … */
export const copyIds = (base, max) => Array.from({ length: max }, (_, i) => (i === 0 ? base : `${base}-${i + 1}`));

/** `PAR`, `PAR 2`: the title of the copy with this id. */
export function copyTitle(title, id) {
  const n = /-(\d+)$/.exec(id)?.[1];
  return n ? `${title} ${n}` : title;
}

/** The lowest number no open copy has. @param {number[]} taken */
export function freeNumber(taken) {
  let n = 1;
  while (taken.includes(n)) n++;
  return n;
}

/**
 * The numbers a row of the PANELS panel has beside its slider while it is on: every copy but the first, and one more to open. The first has
 * one only while it is the one that is closed.
 * @param {number[]} taken the numbers that are open @param {number} max @returns {{ copy: number, open: boolean }[]}
 */
export function copyNumbers(taken, max) {
  if (!taken.length) return [];
  return Array.from({ length: Math.min(Math.max(...taken) + 1, max) }, (_, i) => ({ copy: i + 1, open: taken.includes(i + 1) }))
    .filter(c => c.copy > 1 || !c.open);
}
