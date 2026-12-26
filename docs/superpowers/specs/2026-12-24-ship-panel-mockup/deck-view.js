'use strict';
// The picture of FLIGHT DECK, after the table in flight deck control (Navy photo DVIDS 1548129): the deck with its lines, flat models of the jets with their side numbers. Bow to the right. The table's pins are left out: no source found for their colours.
const DeckView = (() => {
  const P = DeckPlan, J = DeckJets, el = document.getElementById('dkpic'), W = 880, H = 246, K = 2.5, X = (f) => +(W / 2 + (f - 5) * K).toFixed(1), Y = (r) => +(H / 2 + (r + 1) * K).toFixed(1), line = (p) => p.map(([f, r], i) => `${i ? 'L' : 'M'}${X(f)} ${Y(r)}`).join(''); let last = '';
  const { SHAPE, X: TOP, mid } = DeckShapes, STILL = DeckMarks.svg(X, Y, K);
  const shape = (j, cls, p = j, spread = false) => { const k = j.type + (spread && SHAPE[`${j.type}S`] ? 'S' : ''); return `<g transform="translate(${X(p.f)} ${Y(p.r)}) rotate(${(p.h + 90).toFixed(0)}) scale(${K})"><path class="${cls}" d="${SHAPE[k]}"/>${cls === 'to' ? '' : `<path class="top ${k}" d="${TOP[k]}"/>`}</g>`; };
  const label = (j, cls, p = j) => { const a = p.h * Math.PI / 180, m = mid(j.type); return `<text class="${cls}" x="${X(p.f - m * Math.cos(a))}" y="${Y(p.r - m * Math.sin(a)) + 3.2}" text-anchor="middle">${j.side}</text>`; };
  /** @param {object|null} pick the picked jet @param {{ j, p, bad }|null} drag where one is held now @param {boolean} soon a recovery comes: jets in the landing area are marked @param {boolean[]} shut catapults that something blocks */
  function draw(pick, drag, soon, shut) {
    const { jets } = J.d; let o = STILL;
    DeckMarks.JBD.forEach(([f, r, l, w], i) => { o += `<text class="cn ${shut[i] ? 'no' : ''}" x="${X(f + l / 2)}" y="${Y(r + w / 2) + 4.5}" text-anchor="middle">${i + 1}</text>`; });
    if (drag) o += `<path class="zone8" d="${DeckZones[J.d.set].map(z => `${line(z)}Z`).join('')}"/>`;
    const next = DeckPlayers.spotFor('FA18'), list = J.d.set === 'LAUNCH' ? P.KEEP.LAUNCH.map(n => P.place(P.SPOTS[n], n)) : DeckPlayers.free(); if (next && !list.some(q => q.n === next)) list.push(P.place(P.SPOTS[next], next));
    for (const q of list) if (!q.n || !J.at(q.n)) { const a = q.h * Math.PI / 180, at = (m) => [q.f + m * Math.cos(a), q.r + m * Math.sin(a)], side = (m, w) => [at(m)[0] - w * Math.sin(a), at(m)[1] + w * Math.cos(a)]; o += `<g class="open ${q.n && q.n === next ? 'nx' : ''}"><path d="${line([at(q.n ? 2.6 : -4), at(8)])}${line([side(8, -2), side(8, 2)])}"/>${q.n ? `<text x="${X(at(-1.5)[0])}" y="${Y(at(-1.5)[1]) + 4}" text-anchor="middle">${q.n}</text>` : ''}</g>`; }
    for (const j of jets) if (j.way) o += `<path class="way ${J.hot(j) ? 'hot' : ''}" d="${line([[j.f, j.r], ...j.way.path.map(q => [q.f, q.r])])}"/>` + shape(j, 'to', j.way.to);
    for (const j of jets) { const on = j === pick, foul = soon && P.fouls(j) && j.fl?.state !== 'ABOARD'; o += `<g class="jt ${J.hot(j) ? 'hot' : ''} ${on ? 'pk' : ''} ${foul ? 'fo' : ''} ${j.mark === 'DOWN' ? 'dn' : ''}" data-side="${j.side}">${shape(j, 'ac', j, Boolean(j.up) && !j.way)}${label(j, '')}</g>`; }
    if (drag) o += `<g class="dr ${drag.bad ? 'no' : drag.way ? 'inway' : ''}">${shape(drag.j, 'ac', drag.p)}${label(drag.j, '', drag.p)}</g>`;
    if (o !== last) { el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.innerHTML = last = o; }
  }
  const place = (e) => { const b = el.getBoundingClientRect(); return { f: ((e.clientX - b.left) / b.width * W - W / 2) / K + 5, r: ((e.clientY - b.top) / b.height * H - H / 2) / K - 1 }; };
  return { el, draw, place };
})();
