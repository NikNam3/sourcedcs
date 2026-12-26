'use strict';
// The tables of FLIGHT DECK: the launch in its order, catapults, respot, deck, the picked jet, hangar, warnings.
const DeckBoard = (() => {
  const $ = (id) => document.getElementById(id), P = DeckPlan, J = DeckJets, L = DeckLaunch, d = J.d, s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) ($(id).tBodies?.[0] ?? $(id)).innerHTML = html[id] = h; }, { DASH, clock } = DeckWind, NAME = { launch: 'LAUNCH', recover: 'RECOVERY' };
  const start = (w) => w.s ?? s.info[w.key]?.s ?? w.at, ahead = (kind) => Sim.list().filter(w => !w.done && !J.gone(w) && (!kind || w.kind === kind)).sort((a, b) => start(a) - start(b)), coming = (kind) => ahead(kind)[0];
  const LINES = 7, rows = (l, cols, n = LINES) => [...l, ...Array(Math.max(0, n - l.length)).fill(`<tr>${'<td></td>'.repeat(cols)}</tr>`)].join('');
  /** A cell that shows, and one that is pressed. */
  const show = (v, cls = '', tip = '', span = 1) => `<td colspan="${span}" title="${tip}"><span class="${cls}">${v}</span></td>`, key = (a, v, t, tip = '', on = false, span = 1) => `<td colspan="${span}" class="can ${on ? 'live' : ''}" data-a="${a}" data-v="${v}" role="button" tabindex="0" title="${tip}">${t}</td>`;
  const inArea = () => d.jets.filter(j => P.fouls(j)), stands = (k) => d.jets.find(j => j.up === k && !j.way);
  /** Jets of a recovery still to come. */
  const due = (w) => FLIGHTS.f.jets.filter(j => j.event === w.id && !['DECK', 'ABOARD'].includes(j.state)).length, fact = (k, v, tip = '') => `<span title="${tip}"><i>${k}</i><b>${v}</b></span>`;
  function head(w) { const n = w?.kind === 'recover' && coming('launch'); put('dkhead', (w ? fact(`${NAME[w.kind]} ${w.id}`, hhmm(start(w))) + fact('TO GO', w.s !== undefined ? 'OPEN' : clock(start(w) - s.now)) : fact('NEXT', DASH)) + (n ? fact(`LAUNCH ${n.id}`, hhmm(start(n)), 'The launch in the list') : '') + fact('TOWS', J.towing().length || DASH, 'Jets still to be towed') + fact('DONE IN', J.towing().length ? clock(J.left()) : DASH, 'How long the tows still take') + fact('TIME', hhmm(Math.floor(s.now)))); }
  /** When the respot for what comes next must begin at the latest, if the deck is not set for it. */
  function startBy(w) { const kind = w && NAME[w.kind]; return !w || kind === d.set || w.s !== undefined ? null : { kind, t: start(w) - J.takes(kind) }; }
  function launch(pick) {
    const w = coming('launch'), cats = w ? L.plan(w.id) : new Map();
    put('dklau', rows((w ? L.all(w.id) : []).slice(-LINES).map((x, i) => { const j = L.on(x), up = j?.up, k = up ?? cats.get(x), off = Boolean(x.launched), n = j && P.spotOf(j), st = L.stat(x), bad = !off && (L.stray(x) || L.taken(x) || (!up && L.blocks(k).length > 0));
      return `<tr class="${off ? 'gone' : 'can'} ${pick?.fl === x ? 'live' : ''}" ${off ? '' : `data-a="row" data-v="${x.id}" role="button" tabindex="0"`}><td>${i + 1}</td><th scope="row">${x.side}</th><td>${x.type}</td><td>${n || ''}</td><td title="${x.cat ? 'Given' : 'Proposed'}"><span class="${bad ? 'ask' : x.cat || off ? '' : 'm-sug'}">${off ? '' : k}</span></td>${show(st, st === 'NO JET' || st === 'HOLD' ? 'ask' : st === 'ON CAT' ? 'ok' : '')}</tr>`; }), 6));
  }
  function board(w, pick) {
    const near = w && start(w) - s.now < 15, foul = inArea(), next = (t) => DeckPlayers.spotFor(t) || 'NONE', hornet = next('FA18'), room = DeckPlayers.free(), by = startBy(w); launch(pick);
    put('dkcat', rows([1, 2, 3, 4].map(k => { const b = L.blocks(k), j = stands(k); return `<tr><th scope="row">${k}</th>${b.length ? show('BLOCKED', near && w.kind === 'launch' ? 'ask' : '', b.map(x => x.side).join(', ')) : j ? show(j.side) : show('CLEAR', 'ok')}</tr>`; }), 2, 4));
    put('dkset', [['LAUNCH', 'Bow clear, cold jets aft, spots 5 to 8 free for players'], ['RECOVERY', 'Landing area, stern and island clear for players who land, cold jets on the bow']].map(([k, tip]) => `<tr>${key('set', k, k, tip, k === d.set)}${show(k === d.set ? '' : clock(J.takes(k)))}</tr>`).join(''));
    const line = (k, v, cls = '', tip = '') => `<tr><th scope="row">${k}</th>${show(v, cls, tip)}</tr>`;
    put('dkdeck', rows([line('LANDING AREA', foul.length || 'CLEAR', foul.length ? near && w.kind === 'recover' ? 'ask' : '' : 'ok', foul.map(x => x.side).join(', ')), line('RESPOT BY', by ? hhmm(Math.floor(by.t)) : DASH, by && by.t - s.now < 5 ? 'ask' : '', 'The latest time to begin the respot for what comes next'), line('NEXT FA18', hornet, hornet === 'NONE' ? 'ask' : 'ok', 'DCS puts the next Hornet on this spot'), line('NEXT F14', next('F14'), '', 'DCS puts the next Tomcat on this spot'), line('ROOM TO PARK', room.length, '', 'Free places for jets that land'), line('NEXT TO PARK', room[0] ? room[0].n ?? 'ISLAND' : 'NONE', '', 'DCS leads the next jet that lands here')], 2));
    put('dkjet', rows(one(pick), 6));
    put('dkhang', rows(d.below.slice(0, LINES).map((q, i) => `<tr>${key('up', i, q.side, `${q.type}: bring it up`)}<td>${q.type}${q.mark ? ` <span class="${q.mark === 'DOWN' ? 'cs' : 'ok'}">${q.mark}</span>` : ''}</td></tr>`), 2));
  }
  /** The lines of the picked jet: what it is, then what can be done with it. */
  function one(j) {
    if (!j) return []; const x = j.fl, n = !j.none && P.spotOf(j), l = [`<th scope="row" colspan="3">${j.side}</th>${show(j.type, '', '', 3)}`];
    if (x && x.state === 'DECK') {
      const cat = L.catOf(x), ev = ahead('launch').slice(0, 2).map(w => w.id); if (!j.up) { l.push(show('EVENT', '', '', 2) + [0, 1].map(i => (ev[i] ? key('event', ev[i], ev[i], 'In this launch', x.event === ev[i], 2) : show('', '', '', 2))).join(''), key('swap', -1, 'EARLIER', 'One place earlier in the launch', false, 3) + key('swap', 1, 'LATER', 'One place later in the launch', false, 3)); }
      l.push(show('CAT', '', '', 2) + [1, 2, 3, 4].map(k => (j.up ? `<td class="${k === j.up ? 'live' : ''}">${k}</td>` : key('cat', k, k, x.told ? 'Tell him the new catapult' : '', k === cat))).join('')); if (!j.none) { if (!j.up) l.push(x.told ? show('TOLD TO TAXI', 'ok', '', 6) : key('taxi', 1, 'TAXI', 'Tell him to taxi to this catapult', false, 6)); l.push(key('down', 1, 'DOWN', 'Broken: its pilot takes the spare', false, 6)); }
    } else if (!x) {
      l.push(j.way ? key('stop', 1, 'STOP TOW', '', false, 6) : key('turn', -15, 'LEFT', 'Turn it 15 degrees', false, 3) + key('turn', 15, 'RIGHT', 'Turn it 15 degrees', false, 3)); if (!j.way?.down) l.push(key('below', 1, 'TO HANGAR', '', false, 6)); if (n && !j.way) l.push(key('open', n, 'OPEN SPOT', 'Takes the jet away at once: a player can appear here', false, 6));
      l.push(key('mark', 'SPARE', 'SPARE', 'Ready for a pilot whose jet breaks', j.mark === 'SPARE', 3) + key('mark', 'DOWN', 'DOWN', 'Broken', j.mark === 'DOWN', 3));
    }
    return l.map(r => `<tr>${r}</tr>`);
  }
  function alarms(w, note) {
    const out = [], rec = w?.kind === 'recover' ? w : null, foul = inArea().filter(j => j.fl?.state !== 'ABOARD'); if (rec && foul.length) { const to = start(rec) - s.now, late = to < J.left(); if (to < 15) out.push([`LANDING AREA FOUL, RECOVERY ${rec.id} ${hhmm(start(rec))}: ${foul.length > 3 ? `${foul.length} JETS` : foul.map(j => j.side).join(', ')}`, rec.s !== undefined || late]); }
    if (w?.kind === 'launch' && start(w) - s.now < 15) for (const k of [1, 2, 3, 4]) { const b = L.blocks(k); if (b.length) out.push([`CAT ${k} BLOCKED: ${b.map(j => j.side).join(', ')}`, w.s !== undefined]); } const near = w && start(w) - s.now < 15, by = startBy(w), l = w?.kind === 'launch' ? L.list(w.id) : [], late = l.filter(x => !x.told && !x.hold); if (by && by.t - s.now < 5) out.push([`BEGIN RESPOT FOR ${by.kind} BY ${hhmm(Math.floor(by.t))}`, by.t < s.now]);
    if (late.length && start(w) - s.now < 6) out.push([`NOT TOLD TO TAXI: ${late.map(x => x.side).join(', ')}`, 0]); for (const x of l) if (L.stray(x)) out.push([`${x.side} WENT TO CAT ${L.on(x).up}, TOLD CAT ${x.cat}`, 0]); for (const x of l) if (x.needs) out.push([`NO JET FOR THE PILOT OF ${x.side}`, 0]);
    const way = J.inWay(), room = DeckPlayers.free().length; if (near && way.length) out.push([`IN THE TAXI ROUTE: ${way.length > 4 ? `${way.length} JETS` : way.map(j => j.side).join(', ')}`, 0]); if (rec && near && room < due(rec)) out.push([`ROOM TO PARK ${room}, ${due(rec)} TO COME`, 0]); if (!DeckPlayers.spotFor('FA18')) out.push(['NO SPOT FOR A PLAYER', 0]); if (note) out.push([note, 0]);
    put('dkalarm', rows(out.slice(0, 3).map(([t, red]) => `<tr>${show(t, red ? 'attn' : 'ask')}</tr>`), 1, 3));
  }
  function draw(w, pick, note) { head(w); board(w, pick); alarms(w, note); }
  return { draw, coming, start };
})();
