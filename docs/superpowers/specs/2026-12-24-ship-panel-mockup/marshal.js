'use strict';
// The MARSHAL panel: the marshal status board of the carrier's control room, column for column (CCA board 4; Naval Postgraduate School thesis, Jensen and Spegele, 1988, appendix A), in the look of the ISIS screens that replaced the boards; the edge of a real marshal screen in DVIDS 1548126 shows the same first columns.
// Grey dotted: a time that fits the ramp time and is not given yet. Fuel is what the pilot last reported. DELTA is ours; RAMP stands on the real overflow board.
const Marshal = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, LINES = 20, BN = { A: '16', B: '18' }, dash = '\u2013'; // the thesis's two approach buttons; ours come from the frequency plan
  const mm = (t) => hhmm(t).slice(2);
  let edit = null, shown = '', head = '';
  /** Two digits are the next such minute, four are a clock time. */
  const minute = (t) => { if (t.length === 2) { const v = Math.floor(s.now / 60) * 60 + +t; return v < s.now - 5 ? v + 60 : v; } const v = Math.floor(+t / 100) * 60 + (+t % 100); return v + Math.round((s.now - v) / 1440) * 1440; };
  const FIELDS = {
    ang: { text: (j) => j.ang ?? '', ok: (t) => /^\d{1,2}$/.test(t) && +t >= 2 && +t <= 40 && !F.stack().some(x => x !== edit.j && x.ang === +t), set: (j, t) => F.setAngels(j, +t) },
    eat: { text: (j) => j.eat === null ? '' : mm(j.eat), ok: (t) => /^(([01]\d|2[0-3])?[0-5]\d)$/.test(t) && !F.stack().some(x => x !== edit.j && x.eat !== null && hhmm(x.eat) === hhmm(minute(t))), set: (j, t) => F.give(j, minute(t)) },
    said: { text: (j) => j.said?.toFixed(1) ?? '', ok: (t) => /^\d{1,2}(\.\d)?$/.test(t), set: (j, t) => F.report(j, +t) },
    btn: { text: (j) => BN[j.btn] ?? '', ok: (t) => Object.values(BN).includes(t), set: (j, t) => { j.btn = Object.keys(BN).find(k => BN[k] === t); } },
    mode: { text: (j) => j.mode ?? '', ok: (t) => /^[1-3]$/.test(t), set: (j, t) => { j.mode = +t; } },
  };
  const cell = (j, k, cls = '', title = '') => edit?.j === j && edit.k === k ? `<input class="m-in" id="min" value="${FIELDS[k].text(j)}" aria-label="${j.side} ${k}">` : `<button class="${cls}" data-k="${k}" data-j="${j.id}" title="${title}">${FIELDS[k].text(j) || '&ndash;'}</button>`;
  function eat(j, fit) {
    if (f.cas.recover === 1 || j.ang === null) return ''; if (edit?.j === j && edit.k === 'eat') return cell(j, 'eat');
    const p = fit.get(j), ok = f.auto.marshal || j.eat === null || p === undefined || F.fits(j, p), sug = !f.auto.marshal && p !== undefined && (j.eat === null || !ok) ? `<button class="m-sug" data-give="${j.id}" title="Record as given">${mm(p)}</button>` : '';
    return (j.eat === null ? '' : cell(j, 'eat', ok ? '' : 'attn', ok ? '' : 'Does not fit the ramp time')) + sug || cell(j, 'eat');
  }
  /** What is worth a remark, and who has the aircraft once Marshal gave it away. */
  const remark = (j) => j.emerg ? '<span class="attn">EMERGENCY</span>' : j.state === 'BOLTER' ? j.missed : j.state === 'PATTERN' ? 'TOWER' : j.state === 'APPROACH' && j.r <= 8 ? 'APPROACH' : '';
  function row(j, fit, radial) {
    if (!j) return `<tr>${'<td></td>'.repeat(12)}</tr>`;
    const held = j.state === 'STACK', visual = f.cas.recover === 1, gone = j.state === 'PATTERN' || j.state === 'BOLTER' || (j.state === 'APPROACH' && j.r <= 8), at = !visual && j.ang !== null && j.state !== 'INBOUND', side = `<th scope="row">${j.side}</th>`;
    return `<tr class="${gone ? 'gone' : ''}">${side}<td>${j.checked || j.said ? `${cell(j, 'said', j.said < 3 ? 'attn' : '')}${j.saidAt === undefined ? '' : `<i>/</i>${mm(j.saidAt)}`}` : ''}</td><td>${at ? radial : ''}</td><td>${at ? j.ang + 15 : ''}</td><td>${held ? cell(j, 'ang') : j.state === 'INBOUND' ? '' : j.ang ?? ''}</td><td>${held ? eat(j, fit) : j.eat && !visual ? mm(j.eat) : ''}</td><td>${j.btn && f.cas.recover === 3 ? cell(j, 'btn') : ''}</td><td>${j.held === undefined ? '' : mm(j.held)}</td><td>${j.com === undefined ? '' : mm(j.com)}</td><td>${j.state === 'INBOUND' || visual ? '' : cell(j, 'mode')}</td>${side}<td>${remark(j)}</td></tr>`;
  }
  function draw() {
    const fit = F.fitting(s), slot = (j) => (f.cas.recover === 1 ? 0 : j.eat ?? 0) * 100 + (j.ang ?? 0), down = F.committed().sort((a, b) => slot(a) - slot(b)), inb = f.jets.filter(j => j.state === 'INBOUND').sort((a, b) => a.id - b.id), all = [...down, ...F.stack(), ...inb], crs = Sim.current().leg?.crs, r = F.ramp(s);
    const html = Array.from({ length: Math.max(LINES, all.length) }, (_, i) => row(all[i], fit, crs === undefined ? '' : n3(crs + 171))).join('');
    if (html !== shown && !(edit && document.activeElement?.id === 'min')) { $('mrows').innerHTML = shown = html; if (edit) { $('min')?.focus(); $('min')?.select(); } }
    const fact = (k, v, tip) => `<div title="${tip}"><i>${k}</i><b>${v}</b></div>`, cas = f.cas.recover;
    const h = fact('EVENT', F.nextRecovery(s)?.id ?? dash, 'Recovery') + fact('CASE', `<span class="cs">${cas}</span>`, 'Recovery') + fact('CV', cas === 1 ? dash : '1', 'Published approach') + (cas === 1 ? fact('BRC:', crs === undefined ? dash : n3(crs), 'Base recovery course') : fact('FB:', crs === undefined ? dash : n3(crs - 9), 'Final bearing')) + fact('ALT:', '29.92', 'Altimeter') + fact('RAMP', r === null ? dash : hhmm(r), 'The first aircraft is over the ramp') + `<button id="mdb" title="Minutes; takes back every time not flown yet and moves the ramp time"><i>DELTA</i><b class="${f.delta ? 'attn' : ''}">${f.delta ?? dash}</b></button>`;
    if (h !== head) $('mhead').innerHTML = head = h;
  }
  const jet = (id) => f.jets.find(j => j.id === +id), stop = () => { edit = null; shown = ''; Sim.paint(); };
  $('marshal').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset; e.preventDefault();
    if (b.id === 'mdb') { Popup.show(b, { label: 'Delta, minutes', input: true, choices: [4, 6, 8, 10, 12].map(n => [n, n]), on: f.delta, ok: (t) => /^\d{1,2}$/.test(t) && +t >= 4 && +t % 2 === 0, pick: (n) => { f.auto.marshal = false; F.setDelta(s, +n); Sim.paint(); } }); return; } f.auto.marshal = false;
    if (d.give) F.give(jet(d.give), F.fitting(s).get(jet(d.give))); else if (d.k) { document.activeElement?.blur(); edit = { j: jet(d.j), k: d.k }; shown = ''; }
    Sim.paint();
  });
  $('marshal').addEventListener('keydown', (e) => {
    if (e.target.id !== 'min') { if (e.key === 'Enter') e.target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return; }
    if (e.key === 'Escape') return stop(); if (e.key !== 'Enter' && e.key !== 'Tab') return; e.preventDefault(); const F1 = FIELDS[edit.k], t = e.target.value.trim(); if (!F1.ok(t)) { e.target.classList.add('bad'); return; } F1.set(edit.j, t); stop();
  });
  $('marshal').addEventListener('focusout', (e) => { if (e.target.id === 'min' && edit) setTimeout(() => { if (document.activeElement?.id !== 'min') stop(); }); }); // leaving a field never records it
  return { draw };
})();
