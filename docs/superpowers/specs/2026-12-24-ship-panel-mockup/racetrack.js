'use strict';
// The RACETRACK panel, after the ISIS racetrack screen on Carl Vinson (DVIDS 1548129, 1548132) and the "glow" board before it (thesis page 127): who is where on the way to the deck, side number, approach channel, fuel. Marshal, Approach and the Air Boss read the same one.
const Racetrack = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, f = FLIGHTS.f, T = RaceTrack, GAP = 40; let last = '', taken = [];
  const text = (x, y, t, c = '', a = 'start') => `<text class="${c}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a}">${t}</text>`;
  const JET = 'M0-9L2-3L9 2V4L2 2L1.500 7L4 9V10H-4V9L-1.500 7L-2 2L-9 4V2L-2-3Z', plane = (x, y, turn, c = '') => `<path class="pl ${c}" d="${JET}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(0)})"/>`;
  /** Side number with the channel, the fuel under it. */
  const tag = (j, x, y, a = 'start', under = '') => { const bad = j.emerg ? 'em' : j.state === 'ASK' ? 'ask' : ''; return `<g data-j="${j.id}" class="${TOWER.words(j).length ? 'can' : ''}"><rect class="hit" x="${(a === 'end' ? x - 74 : x - 4).toFixed(1)}" y="${(y - 18).toFixed(1)}" width="78" height="38"/>${text(x, y - 2, `${j.side}${j.btn && f.cas.recover === 3 ? ` ${j.btn}` : ''}`, `sd ${bad}`, a)}${text(x, y + 16, under || (j.said?.toFixed(1) ?? ''), !under && j.said && j.said < 3 ? 'low' : '', a)}</g>`; };
  /** Where `j` is on the visual pattern; its legs are those of flights.js, counted from the end. */
  function spot(j) {
    const n = j.path.length - 2 - j.leg, a = j.path[j.leg], b = j.path[j.leg + 1], k = b ? Math.min(1, j.part / Math.hypot(b[0] - a[0], b[1] - a[1])) : 1, V = T.visual;
    if (n <= 0) return V.at('GROOVE', k); if (n < 3) return V.at('180', n === 2 ? k / 2 : 0.5 + k / 2); if (n === 3) return V.at('DOWNWIND', k); if (n === 4) return V.at('BREAK', k);
    if (n === 5) return V.at('INITIAL', j.again ? 0.7 + k * 0.3 : 0.4 + k * 0.6); return V.at('INITIAL', n === 6 ? 0.2 + k * 0.2 : k * 0.2);
  }
  /** Its label goes to the other side of the line when one from another line is there already. */
  function free(x, y, left) { const hit = (l) => { const a = l ? x - 85 : x + 11; return taken.some(b => a < b[0] + 78 && a + 78 > b[0] && Math.abs(y - b[1]) < 38); }, l = hit(left) && !hit(!left) ? !left : left; taken.push([l ? x - 85 : x + 11, y]); return l; }
  /** The aircraft on a line, first one first; one too close behind is drawn a label's height back. */
  function run(track, jets) {
    let o = '', before = Infinity; for (const [j, at0] of jets.sort((a, b) => b[1] - a[1])) { const at = Math.min(at0, before - GAP), { x, y, turn, p } = track.place(at), off = at < -GAP, left = !off && free(x, y, p.lay === 'left'); before = at; if (off) break; o += plane(x, y, turn, j.emerg ? 'em' : '') + tag(j, x + (left ? -15 : 15), y, left ? 'end' : 'start', j.again && j.missed && p.name !== 'GROOVE' ? j.missed : ''); }
    return o;
  }
  const BASE = `<path class="ln" d="${T.d}"/>` + [2, 4, 6, 8, 10].map(n => `<path class="ln" d="M${T.X - 5} ${T.Y(n)}h10"/>${text(T.X - 9, T.Y(n) + 5, n, 'mi', 'end')}`).join('') + text(T.X - 9, 150, 4, 'mi', 'end') + `<path class="ln" d="M${T.X - 5} 145h10"/><path class="hull" d="M${T.X - 3} ${T.SHIP - 42}h6l4 16v40l-3 24h-9l-4-34 3-8z"/>`;
  function draw(c) {
    const up = f.jets.filter(j => !['DECK', 'ABOARD', 'AWAY', 'OUT', 'INBOUND'].includes(j.state) && !j.gone), on = (st) => up.filter(j => j.state === st), kind = f.cas.recover, pat = on('PATTERN'), stack = on('STACK').sort((a, b) => a.ang - b.ang), away = (j) => Math.hypot(j.x - Sim.here().x, j.y - Sim.here().y);
    const line = [...on('APPROACH').map(j => [j, j.r]), ...pat.filter(j => j.direct).map(j => [j, away(j)])].filter(([, r]) => r <= T.FAR);
    taken = []; let o = BASE + run(T.final, line.map(([j, r]) => [j, T.final.at('FINAL', 1 - Math.max(0, r) / T.FAR)])) + run(T.visual, pat.filter(j => !j.direct).map(j => [j, spot(j)])) + run(T.again, on('BOLTER').map(j => { const a = j.path[j.leg], b = j.path[j.leg + 1], k = b ? Math.min(1, j.part / Math.hypot(b[0] - a[0], b[1] - a[1])) : 1; return [j, j.leg < 2 ? T.again.at('UP', (j.leg + k) / 2) : T.again.at(j.leg === 2 ? 'DOWN' : 'TURN', k)]; }));
    o += stack.slice(0, 8).map((j, i) => `<g data-j="${j.id}" class="${TOWER.words(j).length ? 'can' : ''}"><rect class="hit" x="12" y="${52 + i * 44}" width="60" height="40"/>${text(16, 68 + i * 44, j.side, 'sd hold')}${text(16, 86 + i * 44, `A${j.ang}`, 'gn')}</g>`).join('');
    o += [...on('ASK'), ...on('STBD'), ...on('SPIN')].slice(0, 5).map((j, i) => plane(512, 74 + i * 52, 0, j.state === 'ASK' ? 'ask' : '') + tag(j, 527, 74 + i * 52, 'start', j.state === 'ASK' ? 'REQ ZONE' : j.state === 'SPIN' ? 'SPIN' : '')).join('');
    const togo = up.length + f.jets.filter(j => j.state === 'INBOUND').length, crs = c.leg?.crs;
    o += text(16, 26, hhmm(s.now), 'clk') + (crs === undefined ? '' : text(598, 26, kind < 3 ? `BRC ${n3(crs)}` : `FB ${n3(crs - 9)}`, 'sd', 'end')) + text(16, 772, 'TO GO', 'mi') + text(16, 796, togo, 'clk');
    if (o !== last) $('prace').innerHTML = last = o;
  }
  PriflyPick($('prace'));
  return { draw };
})();
