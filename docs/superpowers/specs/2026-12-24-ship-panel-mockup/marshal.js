'use strict';
// The MARSHAL panel: the marshal status board (NAVEDTRA 14342 11-B-8). One row for each jet, the next one down on top.
// Grey dotted: a time that fits the ramp time and is not given yet. Fuel is what the pilot last reported.
const Marshal = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, dme = (j) => Math.hypot(j.x - Sim.here().x, j.y - Sim.here().y);
  let edit = null, shown = '';
  const minute = (t) => { const v = Math.floor(+t / 100) * 60 + (+t % 100); return v + Math.round((s.now - v) / 1440) * 1440; };
  const FIELDS = {
    ang: { text: (j) => j.ang ?? '', ok: (t) => /^\d{1,2}$/.test(t) && +t >= 2 && +t <= 40 && !F.stack().some(x => x !== edit.j && x.ang === +t), set: (j, t) => F.setAngels(j, +t) },
    eat: { text: (j) => j.eat === null ? '' : hhmm(j.eat), ok: (t) => /^([01]\d|2[0-3])[0-5]\d$/.test(t) && !F.stack().some(x => x !== edit.j && x.eat !== null && hhmm(x.eat) === t), set: (j, t) => F.give(j, minute(t)) },
    said: { text: (j) => j.said?.toFixed(1) ?? '', ok: (t) => /^\d{1,2}(\.\d)?$/.test(t), set: (j, t) => { j.said = +t; } },
    btn: { text: (j) => j.btn ?? '', ok: (t) => /^[AB]$/i.test(t), set: (j, t) => { j.btn = t.toUpperCase(); } },
  };
  const cell = (j, k, cls = '', title = '') => edit?.j === j && edit.k === k ? `<input class="m-in" id="min" value="${FIELDS[k].text(j)}" aria-label="${j.side} ${k}">` : `<button class="${cls}" data-k="${k}" data-j="${j.id}" title="${title}">${FIELDS[k].text(j) || '&ndash;'}</button>`;
  function eat(j, fit) {
    if (f.cas.recover === 1 || j.ang === null) return ''; if (edit?.j === j && edit.k === 'eat') return cell(j, 'eat');
    const p = fit.get(j), ok = f.auto.marshal || j.eat === null || p === undefined || F.fits(j, p), sug = !f.auto.marshal && p !== undefined && (j.eat === null || !ok) ? `<button class="m-sug" data-give="${j.id}" title="Record as given">${hhmm(p)}</button>` : '';
    return (j.eat === null ? '' : cell(j, 'eat', ok ? '' : 'attn', ok ? '' : 'Does not fit the ramp time')) + sug || cell(j, 'eat');
  }
  const status = (j) => j.state === 'INBOUND' ? '' : j.state === 'STACK' ? 'HOLD' : j.state === 'BOLTER' ? j.missed : j.state === 'PATTERN' ? 'TOWER' : j.r > 8 ? 'COMM' : `APP ${j.btn ?? ''}`;
  function draw() {
    const fit = F.fitting(s), by = (a, b) => dme(a) - dme(b), down = F.committed().sort((a, b) => (a.state === 'BOLTER') - (b.state === 'BOLTER') || by(a, b)), held = F.stack(), inb = f.jets.filter(j => j.state === 'INBOUND').sort(by); let n = 0;
    const row = (j, c = '') => `<tr class="${c}"><td class="sq">${j.state === 'INBOUND' ? '' : ++n}</td><th scope="row">${j.side}</th><td class="ty">${j.type}</td><td>${j.checked ? cell(j, 'said', j.said < 3 ? 'attn' : '') : ''}</td><td>${j.state === 'STACK' ? eat(j, fit) : j.eat ? hhmm(j.eat) : ''}</td><td>${j.state === 'STACK' ? cell(j, 'ang') : ''}</td><td>${dme(j).toFixed(0)}</td><td>${j.btn && f.cas.recover === 3 ? cell(j, 'btn') : ''}</td><td class="m-st">${status(j)}</td></tr>`;
    const html = down.map(j => row(j)).join('') + held.map(j => row(j)).join('') + inb.map(j => row(j, 'inb')).join('');
    if (html !== shown && !(edit && document.activeElement?.id === 'min')) { $('mrows').innerHTML = shown = html; if (edit) { $('min')?.focus(); $('min')?.select(); } }
    $('mdv').textContent = f.delta ?? '\u2013'; $('mdv').classList.toggle('attn', Boolean(f.delta));
    $('mtogo').textContent = F.airborne().length; const crs = Sim.current().leg?.crs;
    if (f.cas.recover === 1 || down.some(j => j.state === 'PATTERN')) { PatternPicture.draw($('mpic'), [...down, ...held]); MarshalPicture.clear($('mpic')); } else { MarshalPicture.draw($('mpic'), { down, held, radial: crs === undefined ? '' : n3(crs + 171), dme }); PatternPicture.clear($('mpic')); }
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
