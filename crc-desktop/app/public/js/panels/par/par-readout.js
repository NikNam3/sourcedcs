'use strict';

// The PAR panel's readout (crc-sync docs/adr/0190, V26-PLAN-PAR §4.7): the flight's callsign, type and beacon (from the
// flight record), the range big, GS and VS; then `EL 0.2° ↑ 35 ft`, `AZ 0.4° L`, ALT, `FIN HDG 049  HDG 054` (`—` without
// a field wind). Grey unless a problem: red outside the controller's tolerance above DA, amber NO PLOT. A click on the
// callsign selects the strip. No call is offered here: the calls are typed on the STRIPS command line (ADR 0178 §5).

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

function item(label, value, level = '', key = label) {
  const s = el('span', `par-dev-item${level ? ` par-${level}` : ''}`);
  s.dataset.parDev = key.toLowerCase().replace(/\s+/g, '-');
  s.dataset.level = level;
  s.append(document.createTextNode(`${label} `), el('b', null, value));
  return s;
}

/**
 * @param {HTMLElement} root
 * @param {object} ro par-model.js readoutModel's
 * @param {object} hd par-model.js headingsModel's
 * @param {() => void} onCallsign selects the strip
 */
export function renderReadout(root, ro, hd, onCallsign) {
  const flight = el('div', 'par-row par-flight');
  const cs = el('button', 'par-cs', ro.callsign);
  cs.type = 'button';
  cs.dataset.par = 'callsign';
  cs.addEventListener('click', onCallsign);
  flight.append(cs, el('span', 'par-v', ro.type));
  if (ro.beacon) flight.append(el('span', 'par-v par-beacon', ro.beacon));
  flight.append(item('GS', ro.gs), item('VS', ro.vs));
  const range = el('span', 'par-right par-range');
  const big = el('span', null, ro.range);
  big.dataset.par = 'range';
  range.append(big, el('small', null, 'NM'));
  flight.append(range);

  const dev = el('div', 'par-dev');
  dev.append(item('EL', ro.el, ro.elSev), item('AZ', ro.az, ro.azSev), item('ALT', ro.alt));
  const fin = item('FIN HDG', hd.needed || '—');
  const now = item('HDG', hd.current || '—');
  fin.title = hd.title;
  dev.append(fin, now);
  const msg = el('div', ro.noPlot ? 'par-msg par-attn' : 'par-msg', ro.noPlot);
  msg.dataset.par = 'msg';
  root.replaceChildren(flight, dev, msg);
}
