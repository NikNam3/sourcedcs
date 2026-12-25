'use strict';
// The flight deck from above, bow up, every jet on it where it stands. Metres right of the centre line and ahead of the middle; about a Nimitz.
const DeckPicture = (() => {
  const K = 1.38, CX = 78, CY = 262, X = (m) => +(CX + m * K).toFixed(1), Y = (m) => +(CY - m * K).toFixed(1), line = (p) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x)} ${Y(y)}`).join('');
  const HULL = [[-13, 166], [13, 166], [18, 150], [21, 105], [36, 92], [38, 60], [38, -98], [30, -118], [24, -166], [-20, -166], [-26, -128], [-42, -88], [-42, 58], [-30, 78], [-20, 84], [-18, 150]];
  const AXIS = (y) => 6 - (y + 166) * Math.tan(9 * Math.PI / 180), EDGE = (w) => [[AXIS(-166) + w, -166], [AXIS(58) + w, 58]];
  const CATS = [[[11, 78], [11, 160]], [[-7, 74], [-7, 160]], [[-15, -18], [-28, 68]], [[-28, -26], [-36, 48]]];
  const SPOTS = [[30, 82], [30, 65], [30, 48], [30, 31], [30, 14], [30, -3], [30, -86], [27, -104], [23, -122], [21, -140], [12, 28], [12, 11], [12, -6], [-20, -120]];
  const STILL = `<path class="hull" d="${line(HULL)}Z"/><path class="area" d="${line([...EDGE(-12), ...EDGE(12).reverse()])}Z"/><path class="ln da" d="${line(EDGE(0))}"/>` + [-112, -99, -86, -73].map(y => `<path class="ln" d="M${X(AXIS(y) - 13)} ${Y(y)}L${X(AXIS(y) + 13)} ${Y(y + 4)}"/>`).join('')
    + CATS.map((c, i) => `<path class="ln" d="${line(c)}"/><text class="sc" x="${X(c[0][0])}" y="${Y(c[0][1]) + 24}" text-anchor="middle">${i + 1}</text>`).join('') + `<path class="isl" d="${line([[27, -28], [36, -28], [36, -62], [27, -62]])}Z"/>`;
  const at = new Map(); let last = '';
  /** Which catapult each jet of a launch goes to. */
  const cat = (i) => i % 4 + 1;
  /** `next`: the jets of the coming launch in order; `onCats`: they stand on the catapults now. True when something is in the landing area. */
  function draw(el, jets, next, onCats, now, wind) {
    let o = STILL; const here = jets.filter(j => j.state === 'DECK' || j.state === 'ABOARD'), used = new Set();
    for (const [id] of at) if (!here.some(j => j.id === id)) at.delete(id); for (const v of at.values()) used.add(v);
    for (const j of [...next, ...here]) if (here.includes(j) && !at.has(j.id) && !(j.state === 'ABOARD' && now - j.trapped < FLIGHTS.CLEAR)) { const k = SPOTS.findIndex((_, i) => !used.has(i)); if (k >= 0) { at.set(j.id, k); used.add(k); } }
    for (const j of here) {
      const n = next.indexOf(j), roll = j.state === 'ABOARD' && now - j.trapped < FLIGHTS.CLEAR, up = onCats && n >= 0 && n < 4 && j.state === 'DECK'; let p = SPOTS[at.get(j.id)], h = 270;
      if (roll) { p = [AXIS(-55), -55]; h = 351; } else if (up) { p = CATS[cat(n) - 1][0]; h = n < 2 ? 0 : 352; } if (!p) continue;
      const hot = roll || (n >= 0), x = X(p[0]), y = Y(p[1]), left = up && n % 2 === 1, inner = !up && !roll && p[0] === 12; o += `<path class="${hot ? 'ac' : 'dm'}" transform="translate(${x} ${y}) rotate(${h})" d="M0 -11L2 -3 8 3V5L2 4 4 9H-4L-2 4 -8 5V3L-2 -3Z"/>` + `<text class="${hot ? '' : 'sc'}" x="${up ? (left ? x - 11 : x + 11) : roll ? x - 13 : inner ? x - 14 : 137}" y="${y + 4}" text-anchor="${left || roll || inner ? 'end' : 'start'}">${j.side}</text>`;
    }
    const a = Math.atan2(wind.cross, wind.along) * 180 / Math.PI; o += `<path class="wd" transform="translate(${CX} 26) rotate(${a.toFixed(0)})" d="M0 -15V13M-5 6L0 14L5 6"/>`;
    if (o !== last) { el.setAttribute('viewBox', '0 0 172 500'); el.innerHTML = last = o; }
  }
  return { draw, cat };
})();
