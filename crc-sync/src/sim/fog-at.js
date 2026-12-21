'use strict';

// The mission's fog at one moment (ADR 0188; the human, 2026-12-21: the editor's manual fog is a timeline DCS slides
// along). sim.weather's `fog` is null or `{ keys: [{ atZuluMs, visibilityM, thicknessM }] }` in time order, the older
// static fog being one key. Before the first key the first holds, after the last the last; between two keys both values
// slide in a straight line (DCS slides between the editor's keys, checked by hand on the server). A fog of no thickness
// is no fog. Pure.

/**
 * @param {{ keys: Array<{ atZuluMs: number, visibilityM: number, thicknessM: number }> }|null} fog
 * @param {number} zuluMs the mission clock
 * @returns {{ visibilityM: number, thicknessM: number }|null}
 */
function fogAt(fog, zuluMs) {
  const keys = fog?.keys ?? [];
  if (keys.length === 0) return null;
  const next = keys.findIndex(k => k.atZuluMs > zuluMs);
  let at;
  if (next === 0) at = keys[0];
  else if (next === -1) at = keys[keys.length - 1];
  else {
    const a = keys[next - 1];
    const b = keys[next];
    const f = (zuluMs - a.atZuluMs) / (b.atZuluMs - a.atZuluMs);
    at = { visibilityM: a.visibilityM + f * (b.visibilityM - a.visibilityM), thicknessM: a.thicknessM + f * (b.thicknessM - a.thicknessM) };
  }
  return at.thicknessM > 0 ? { visibilityM: at.visibilityM, thicknessM: at.thicknessM } : null;
}

module.exports = { fogAt };
