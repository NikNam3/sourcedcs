'use strict';
// The tables of FLIGHT DECK: the launch in its order, catapults, respot, deck, hangar, warnings. They only show; a line picks its jet. What can be done stands on the buttons (deck-keys.js).
const DeckBoard = (() => {
  const $ = (id) => document.getElementById(id), P = DeckPlan, J = DeckJets, L = DeckLaunch, d = J.d, s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) ($(id).tBodies?.[0] ?? $(id)).innerHTML = html[id] = h; }, { DASH, clock } = DeckWind, NAME = { launch: 'LAUNCH', recover: 'RECOVERY' };
  const start = (w) => w.s ?? s.info[w.key]?.s ?? w.at, ahead = (kind) => Sim.list().filter(w => !w.done && !J.gone(w) && (!kind || w.kind === kind)).sort((a, b) => start(a) - start(b)), coming = (kind) => ahead(kind)[0];
  const LINES = 7, rows = (l, cols, n = LINES) => [...l, ...Array(Math.max(0, n - l.length)).fill(`<tr>${'<td></td>'.repeat(cols)}</tr>`)].join('');
  const show = (v, cls = '', tip = '') => `<td title="${tip}"><span class="${cls}">${v}</span></td>`;
  const inArea = () => d.jets.filter(j => P.fouls(j)), stands = (k) => d.jets.find(j => j.up === k && !j.way);
  /** Jets of a recovery still to come. */
  const due = (w) => FLIGHTS.f.jets.filter(j => j.event === w.id && !['DECK', 'ABOARD'].includes(j.state)).length, fact = (k, v, tip = '', cls = '') => `<span title="${tip}" class="${cls}"><i>${k}</i><b>${v}</b></span>`;
  function head(w) { const tows = J.towing().length, by = startBy(w), n = w?.kind === 'recover' && coming('launch'); put('dkhead', (w ? fact(`${NAME[w.kind]} ${w.id}`, hhmm(start(w))) + fact('TO GO', w.s !== undefined ? 'OPEN' : clock(start(w) - s.now)) : fact('NEXT', DASH)) + (n ? fact(`LAUNCH ${n.id}`, hhmm(start(n)), 'The launch in the list') : '') + (tows ? fact('TOWS', `${tows}/${clock(J.left())}`, 'Jets still to be towed, and how long it takes') : fact('RESPOT', by ? hhmm(Math.floor(by.t)) : DASH, by ? `Begin at the latest; it takes ${clock(J.takes(by.kind))}` : 'The deck is set for what comes next', !by || by.t - s.now >= 5 ? '' : by.t < s.now ? 'late' : 'soon')) + fact('TIME', hhmm(Math.floor(s.now)))); }
  /** When the respot for what comes next must begin at the latest (for a launch: before its pilots appear), if the deck is not set for it. */
  function startBy(w) { const kind = w && NAME[w.kind]; return !w || kind === d.set || w.s !== undefined ? null : { kind, t: start(w) - (w.kind === 'launch' ? DeckPlayers.EARLY : 0) - J.takes(kind) }; }
  function launch(pick) {
    const w = coming('launch'), cats = w ? L.plan(w.id) : new Map();
    put('dklau', rows((w ? L.all(w.id) : []).slice(-LINES).map((x, i) => { const j = L.on(x), up = j?.up, k = up ?? cats.get(x), off = Boolean(x.launched), n = j && P.spotOf(j), st = L.stat(x), bad = !off && (L.stray(x) || L.taken(x) || (!up && L.blocks(k).length > 0));
      return `<tr class="${off ? 'gone' : 'can'} ${pick?.fl === x ? 'live' : ''}" ${off ? '' : `data-pick="${x.side}" tabindex="0"`}><td>${i + 1}</td><th scope="row">${x.side}</th><td>${x.type}</td><td>${n || ''}</td><td title="${x.cat ? 'Given' : 'Proposed'}"><span class="${bad ? 'ask' : x.cat || off ? '' : 'm-sug'}">${off ? '' : k}</span></td>${show(st, st === 'NO JET' || st === 'HOLD' || (['PARKED', 'READY'].includes(st) && start(w) - s.now < 6) ? 'ask' : st === 'ON CAT' ? 'ok' : '')}</tr>`; }), 6));
  }
  function board(w, pick) {
    const near = w && start(w) - s.now < 15, foul = inArea(), next = (t) => DeckPlayers.spotFor(t) || 'NONE', hornet = next('FA18'), room = DeckPlayers.free(); launch(pick);
    put('dkcat', rows([1, 2, 3, 4].map(k => { const b = L.blocks(k), j = stands(k); return `<tr><th scope="row">CAT ${k}</th>${b.length ? show('BLOCKED', near && w.kind === 'launch' ? 'ask' : '', b.map(x => x.side).join(', ')) : j ? show(j.side) : show('CLEAR', 'ok')}</tr>`; }).concat(`<tr><th scope="row" title="Landing area">LA</th>${show(foul.length ? foul.map(x => x.side).slice(0, 3).join(' ') : 'CLEAR', foul.length ? near && w.kind === 'recover' && foul.some(x => x.fl?.state !== 'ABOARD') ? (w.s !== undefined || start(w) - s.now < J.left() ? 'attn' : 'ask') : '' : 'ok')}</tr>`), 2));
    const line = (k, v, cls = '', tip = '') => `<tr><th scope="row">${k}</th>${show(v, cls, tip)}</tr>`;
    put('dkdeck', rows([line('FA18', hornet, hornet === 'NONE' ? 'ask' : 'ok', 'DCS puts the next Hornet on this spot'), line('F14', next('F14'), '', 'DCS puts the next Tomcat on this spot'), line('LDG', room[0] ? room[0].n ?? 'ISL' : 'NONE', '', 'The next jet that lands parks here; ISL: beside the island'), line('OPEN', room.length, near && w.kind === 'recover' && room.length < due(w) ? 'ask' : '', 'Places left for jets that land')], 2));
    put('dkhang', rows(d.below.slice(0, LINES).map(q => `<tr class="can ${pick === q ? 'live' : ''}" data-pick="${q.side}" tabindex="0"><td>${q.side}</td><td>${q.type}${q.mark ? ` <span class="${q.mark === 'DOWN' ? 'cs' : 'ok'}">${q.mark}</span>` : ''}</td></tr>`), 2));
  }
  /** One line for what has no cell of its own; everything else warns where it stands. */
  function alarms(w, note) {
    const way = w && start(w) - s.now < 15 ? J.inWay() : [], text = note || (way.length ? `TAXI ROUTE ${way.length > 6 ? `${way.length} JETS` : way.map(j => j.side).join(' ')}` : '');
    put('dkalarm', `<tr>${show(text, text ? 'ask' : '')}</tr>`);
  }
  function draw(w, pick, note) { head(w); board(w, pick); alarms(w, note); }
  return { draw, coming, ahead, start };
})();
