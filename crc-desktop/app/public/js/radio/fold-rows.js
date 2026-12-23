'use strict';

// Folding the radios of many Positions of one Facility into one row of the panel, one row per Facility: a controller
// has up to two radios per Position (a whole Center: one per sector), all tuned and all in one group, and seldom needs
// them singly. Pure; it changes what is drawn, never the radio set. The row itself is fold-row.js.

/**
 * @param {object[]} radios one section's radios, in order
 * @param {(positionId: string) => { id: string, label: string }|null} foldOf what a Position's radios fold into, or null
 * @returns {Array<{ radio: object }|{ fold: { id, label }, radios: object[], positions: number }>} a fold stands where
 *   its first radio did; the radios of one Position alone are not folded
 */
export function foldRows(radios, foldOf) {
  const folds = new Map();
  const foldAt = radios.map(r => (r.kind === 'POSITION' ? foldOf(r.positionId) : null));
  radios.forEach((radio, i) => {
    const fold = foldAt[i];
    if (!fold) return;
    if (!folds.has(fold.id)) folds.set(fold.id, { fold, radios: [], positions: 0 });
    folds.get(fold.id).radios.push(radio);
  });
  for (const f of folds.values()) f.positions = new Set(f.radios.map(r => r.positionId)).size;
  const drawn = new Set();
  return radios.flatMap((radio, i) => {
    const fold = foldAt[i] && folds.get(foldAt[i].id);
    if (!fold || fold.positions < 2) return [{ radio }];
    if (drawn.has(fold)) return [];
    drawn.add(fold);
    return [fold];
  });
}
