'use strict';

// A Position's text in the Acting As list (radar-panel.js): its frequencies and who holds it (crc-sync docs/adr/0105,
// 0110). Pure: no DOM, no state. The LC/GC combination line, the LUAW warning and the hat rows went with the FLIGHT
// STRIPS panel (state model stage 2, Task 17).

/** "GND 275.8" for one entry. */
export function formatFrequency(f) {
  return `${f.label} ${Number(f.mhz).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0')}`;
}

/**
 * Who holds a Position, for the Acting As list: the Primary's name when it is someone else, '' when it is nobody or this
 * controller (the toggle already says that). A Primary with no name is still someone: "taken".
 * @param {{primary?:{controllerId:string, controllerName?:string}|null}|null} position
 * @param {string|null} selfId
 */
export function heldByOtherText(position, selfId) {
  const p = position && position.primary;
  if (!p || !p.controllerId || p.controllerId === selfId) return '';
  return p.controllerName ? String(p.controllerName) : 'taken';
}

/** "GND 275.8 · TWR 251.0", or '' when the Position has none. */
export function formatFrequencies(frequencies) {
  return (frequencies || []).map(formatFrequency).join(' · ');
}
