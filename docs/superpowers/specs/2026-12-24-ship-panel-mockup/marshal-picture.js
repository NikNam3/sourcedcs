'use strict';
// The Case III recovery as a picture beside the marshal board: the ship on top, the final bearing down, the stack at its end.
// Not to scale: 0 to 12 NM wide, 12 to 21 narrow, the stack one step for each 1,000 ft. Layout of the old MARSHAL panel (ADR 0114).
const MarshalPicture = (() => {
  const X = 170, LEFT = 62, Y = (d) => d <= 12 ? 62 + d * 27 : d <= 21 ? 386 + (d - 12) * 9 : 467 + (d - 21) * 17;
  const PLANE = 'M0-11L2.3-3.2 12 1.4V3.7L2.3 1.8 1.6 7.8 4.6 10V11.5L0 10-4.6 11.5V10L-1.6 7.8-2.3 1.8-12 3.7V1.4L-2.3-3.2Z';
  const text = (x, y, t, c = '', a = 'start') => `<text class="${c}" x="${x}" y="${y + 4}" text-anchor="${a}">${t}</text>`;
  const last = new WeakMap();
  function draw(el, { down, held, radial, dme }) {
    const top = Math.max(26, ...held.map(j => j.ang + 15)) + 1, y0 = Y(21) - 7, y1 = Y(top), L = X - 34; let o = `<path class="ln" d="M${X} ${Y(0)}V${Y(12)}M${X} ${Y(21)}V${y1}"/><path class="ln" d="M${X} ${Y(12)}V${Y(21)}"/>`;
    o += `<path class="ln" d="M${X} ${Y(0)}V${Y(0) - 22}C${X} 8 ${LEFT} 8 ${LEFT} ${Y(0) - 22}V${Y(6)}C${LEFT} ${Y(7.4)} ${X} ${Y(7.4)} ${X} ${Y(6)}"/><path class="ln" d="M${X} ${y1}C${X} ${y1 + 22} ${L} ${y1 + 22} ${L} ${y1}V${y0}C${L} ${y0 - 22} ${X} ${y0 - 22} ${X} ${y0}"/>`;
    o += `<path class="sh" d="M${X - 7} ${Y(0) + 10}L${X - 9} ${Y(0) - 18} ${X + 1} ${Y(0) - 26} ${X + 9} ${Y(0) - 14} ${X + 7} ${Y(0) + 10}Z"/>`;
    for (const d of [2, 4, 6, 8, 10, 12, 21]) o += `<path class="ln" d="M${X - 5} ${Y(d)}H${X + 5}"/>` + text(X - 12, Y(d), d, 'sc', 'end');
    for (const j of held) { const y = Y(j.ang + 15); o += `<path class="fx" d="M${X - 4} ${y}H${X + 4}"/>` + text(X + 16, y, `${j.side} A${j.ang}`, j.est ? '' : 'sc'); }
    for (const j of down) { const round = j.state === 'BOLTER', d = Math.min(top, dme(j)), x = round ? LEFT : X; o += `<path class="ac" d="${PLANE}" transform="translate(${x} ${Y(d)}) rotate(${round ? 180 : 0})"/>` + text(x + 17, Y(d), `${j.side} ${j.btn ?? ''}`); }
    o += text(L - 8, (y0 + y1) / 2, radial, 'sc', 'end'); el.setAttribute('viewBox', `0 0 290 ${Y(26) + 48 + Math.max(0, y1 - Y(27))}`); if (last.get(el) !== o) { el.innerHTML = o; last.set(el, o); }
  }
  return { draw, clear: (el) => last.delete(el) };
})();
