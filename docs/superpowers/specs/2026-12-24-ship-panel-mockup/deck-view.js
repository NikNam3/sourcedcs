'use strict';
// The picture of FLIGHT DECK, after the table in flight deck control (Navy photo DVIDS 1548129): dark deck, white lines, flat models of the jets with their side numbers. Bow to the right. The table's pins are left out: no source found for their colours.
const DeckView = (() => {
  const P = DeckPlan, J = DeckJets, el = document.getElementById('dkpic'), W = 880, H = 262, K = 2.5, X = (f) => +(W / 2 + f * K).toFixed(1), Y = (r) => +(H / 2 + r * K).toFixed(1), line = (p) => p.map(([f, r], i) => `${i ? 'L' : 'M'}${X(f)} ${Y(r)}`).join(''); let last = '';
  // seen from above, nose up, metres; wings folded or swept, spread on a catapult
  const SHAPE = {
    FA18: 'M0 -8.6L1 -5 1.3 -2.5 4.2 1.5V4.2L1.8 4 3.6 7V8.2L1 7.6H-1L-3.6 8.2V7L-1.8 4 -4.2 4.2V1.5L-1.3 -2.5 -1 -5Z', FA18S: 'M0 -8.6L1 -5 1.3 -2.5 6.6 1V3.6L1.8 4 3.6 7V8.2L1 7.6H-1L-3.6 8.2V7L-1.8 4 -6.6 3.6V1L-1.3 -2.5 -1 -5Z',
    F14: 'M0 -9.5L1.1 -5.5 2 -2.5 5 5.2V7L3 6.4 4.8 8.6V9.4L1.2 8.4H-1.2L-4.8 9.4V8.6L-3 6.4 -5 7V5.2L-2 -2.5 -1.1 -5.5Z', F14S: 'M0 -9.5L1.1 -5.5 2 -2.5 9.4 1V2.8L2.6 3 4.8 8.6V9.4L1.2 8.4H-1.2L-4.8 9.4V8.6L-2.6 3 -9.4 2.8V1L-2 -2.5 -1.1 -5.5Z',
    E2: 'M0 -8.8L1.3 -7V-3L4.4 -2V5.5L1.2 4V6.5H3.8V8.6H-3.8V6.5H-1.2V4L-4.4 5.5V-2L-1.3 -3V-7Z', S3: 'M0 -8L1.2 -6V-2L4.5 -1V3L1.2 2.5V6L3.6 7V8.2H-3.6V7L-1.2 6V2.5L-4.5 3V-1L-1.2 -2V-6Z', H60: 'M0 -6.5L1.3 -4.5V1L.5 3V7H2V8H-2V7H-.5V3L-1.3 1V-4.5Z',
  };
  const edge = (z) => [[-166, P.axis(-166) + z], [74, P.axis(74) + z]], box = ([a, b, c, e]) => [[a, c], [b, c], [b, e], [a, e]];
  const STILL = `<path class="hull" d="${line(P.HULL)}Z"/>` + P.LIFTS.map((l, i) => `<path class="lift" d="${line(box(l))}Z"/>`).join('') + `<path class="lz" d="${line([...edge(-P.HALF), ...edge(P.HALF).reverse()])}Z"/><path class="mid" d="${line(edge(0))}"/>` + [-112, -100, -88, -76].map(f => `<path class="wire" d="M${X(f)} ${Y(P.axis(f) - 13)}L${X(f + 4)} ${Y(P.axis(f) + 13)}"/>`).join('')
    + P.CATS.map(c => `<path class="cat" d="${line([[c.f, c.r], c.end])}"/>`).join('') + `<path class="isl" d="${line(P.ISLAND)}Z"/>`;
  const shape = (j, cls, p = j, spread = false) => `<path class="${cls}" transform="translate(${X(p.f)} ${Y(p.r)}) rotate(${(p.h + 90).toFixed(0)}) scale(${K})" d="${SHAPE[j.type + (spread ? 'S' : '')] ?? SHAPE[j.type]}"/>`;
  const label = (j, cls, p = j) => `<text class="${cls}" x="${X(p.f)}" y="${Y(p.r) + 4}" text-anchor="middle">${j.side}</text>`;
  /** @param {object|null} pick the picked jet @param {{ j, p, bad }|null} drag where one is held now @param {boolean} soon a recovery comes: jets in the landing area are marked @param {boolean[]} shut catapults that something blocks */
  function draw(pick, drag, soon, shut) {
    const { jets, open } = J.d; let o = STILL;
    P.CATS.forEach((c, i) => { o += `<text class="cn ${shut[i] ? 'no' : ''}" x="${X(c.end[0]) - 12}" y="${Y(c.end[1]) + (i === 0 || i === 2 ? 16 : -7)}">${i + 1}</text>`; });
    for (const [n, [f, r, h]] of Object.entries(P.SPOTS)) { if (+n === open) o += `<g class="open" data-spot="${n}">${shape({ type: 'FA18' }, 'gh', { f, r, h })}<text x="${X(f)}" y="${Y(r) + 4}" text-anchor="middle">${n}</text></g>`; else if (!J.at(+n)) o += `<g class="gear" data-spot="${n}"><path d="M${X(f) - 5} ${Y(r) - 5}h10v10h-10zM${X(f) - 5} ${Y(r) - 5}l10 10m0 -10l-10 10"/><rect class="hit" x="${X(f) - 14}" y="${Y(r) - 20}" width="28" height="40"/></g>`; }
    for (const j of jets) if (j.way) o += `<path class="way ${J.hot(j) ? 'hot' : ''}" d="${line([[j.f, j.r], ...j.way.path.map(q => [q.f, q.r])])}"/>` + shape(j, 'to', j.way.to);
    for (const j of jets) { const on = j === pick, foul = soon && P.fouls(j) && j.fl?.state !== 'ABOARD'; o += `<g class="jt ${J.hot(j) ? 'hot' : ''} ${on ? 'pk' : ''} ${foul ? 'fo' : ''}" data-side="${j.side}">${shape(j, 'ac', j, Boolean(j.up) && !j.way)}${label(j, '')}</g>`; }
    if (drag) o += `<g class="dr ${drag.bad ? 'no' : ''}">${shape(drag.j, 'ac', drag.p)}${label(drag.j, '', drag.p)}</g>`;
    if (o !== last) { el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.innerHTML = last = o; }
  }
  const place = (e) => { const b = el.getBoundingClientRect(); return { f: ((e.clientX - b.left) / b.width * W - W / 2) / K, r: ((e.clientY - b.top) / b.height * H - H / 2) / K }; };
  const icon = (type) => `<svg viewBox="-9 -10 18 20" width="20" height="22"><path d="${SHAPE[type]}"/></svg>`;
  return { el, draw, place, icon };
})();
