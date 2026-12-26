'use strict';
// The STATUS BOARD: one list for all events under way, after the ISIS status screens (Navy photo 020801-N-7871M-001, DVIDS 1548126): a line per event with its Cases and times, then a line per aircraft that keeps its place.
const PriflyBoard = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, MOST = 3, LINES = 24; let last = '';
  const NAMES = ['CARLTON', 'DOWNING', 'REYES', 'KOEHR', 'HAUPT', 'SMITH', 'HARTMAN', 'FARMER', 'HOBSON', 'FURCO', 'HUBER', 'PARKER', 'GRAY', 'LEWIS', 'CONK', 'FERGUS', 'WILEY', 'SPAHR'], pilot = (j) => NAMES[(j.id + NAMES.length) % NAMES.length]; // the players' names in CRC
  /** Where an aircraft is now, in words; the times off and aboard have columns of their own. */
  function profile(j, k) {
    if (j.state === 'DECK') return j.hold ? 'HOLD' : `CAT ${DeckLaunch.catOf(j)}`; if (j.state === 'ABOARD') return ''; if (j.gone) return 'BINGO'; if (['OUT', 'AWAY'].includes(j.state)) return ''; if (j.state === 'INBOUND') return 'INBOUND';
    if (j.state === 'ASK') return 'REQ ZONE'; if (j.emerg) return 'EMERGENCY'; if (j.state === 'STBD') return 'STARBOARD DELTA'; if (j.state === 'SPIN') return 'SPIN';
    if (j.state === 'STACK') return `ANGELS ${j.ang}`; if (j.state === 'APPROACH') return `${Math.max(0, j.r).toFixed(1)} NM`; if (j.state === 'BOLTER') return j.missed;
    const n = j.path.length - 2 - j.leg; return n === 0 ? 'GROOVE' : j.direct ? 'STRAIGHT IN' : n < 3 ? '180' : n === 3 ? 'DOWNWIND' : j.again ? j.missed : n === 4 ? 'BREAK' : 'INITIAL';
  }
  const flying = (j) => !j.gone && !['DECK', 'ABOARD'].includes(j.state), start = (w) => w && w.len ? w.s ?? s.info[w.key]?.s ?? w.at : null, time = (w) => { const t = start(w); return t === null ? '\u2013' : hhmm(t); };
  const HEAD = [['EVT', 'Event'], ['SIDE', 'Side number'], ['PILOT', ''], ['TYPE', ''], ['ATD', 'Time off'], ['SIDE', 'Side number'], ['ST/TM', 'Fuel state, thousands of pounds, and the minute it was reported'], ['PROFILE', ''], ['ATA', 'Time aboard']];
  function draw(c) {
    const landing = F.nextRecovery(s)?.id, of = (id) => f.jets.filter(j => j.event === id || (!j.event && id === landing)), R = ['', '1', '2', '3'];
    const shown = s.events.filter(e => (e.recover.len && !e.recover.done) || (e.launch.len && !e.launch.done) || of(e.id).some(j => flying(j) && j.state !== 'AWAY')).slice(0, MOST), live = (w) => w === c.win && w.s !== undefined ? 'live' : '';
    const event = (e) => `<tr><td>EVENT <b>${e.id}</b></td><td class="${live(e.launch)}">CASE <b class="cs">${R[f.cas.launch]}</b> LAUNCH <b>${time(e.launch)}</b></td><td class="${live(e.recover)}">CASE <b class="cs">${R[f.cas.recover]}</b> RECOVERY <b>${time(e.recover)}</b></td><td>TO GO <b>${of(e.id).filter(flying).length}</b></td></tr>`;
    const line = (j, k) => { const up = flying(j), side = `<th scope="row"><span class="${j.emerg && up ? 'em' : ''}">${j.side}</span></th>`; return `<tr data-j="${j.id}" class="${j.state === 'ABOARD' || j.gone ? 'gone' : TOWER.words(j).length ? 'can' : ''}"><td>${j.event || ''}</td>${side}<td>${pilot(j)}</td><td>${j.type}</td><td>${j.launched ? hhmm(j.launched) : ''}</td>${side}<td>${j.said && up ? `<span class="${j.said < 3 ? 'em' : ''}">${j.said.toFixed(1)}</span>${j.saidAt === undefined ? '' : `/${hhmm(j.saidAt).slice(2)}`}` : ''}</td><td><span class="${j.state === 'ASK' || j.hold ? 'ask' : ''}">${profile(j, k)}</span></td><td>${j.trapped ? hhmm(j.trapped) : ''}</td></tr>`; };
    const EMPTY = `<tr>${'<td></td>'.repeat(HEAD.length)}</tr>`, rows = shown.flatMap((e, i) => [...(i ? [EMPTY] : []), ...of(e.id).map(line)]); while (rows.length < LINES) rows.push(EMPTY);
    const h = `<table class="evs" aria-label="Events"><tbody>${Array.from({ length: MOST }, (_, i) => shown[i] ? event(shown[i]) : '<tr><td></td><td></td><td></td><td></td></tr>').join('')}</tbody></table><table aria-label="Aircraft"><colgroup>${[52, 62, 142, 72, 72, 62, 100, 0, 72].map(w => w ? `<col style="width:${w}px">` : '<col>').join('')}</colgroup><thead><tr>${HEAD.map(([n, t]) => `<th title="${t}">${n}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
    if (h !== last) $('pboard').innerHTML = last = h;
  }
  PriflyPick($('pboard'));
  return { draw };
})();
