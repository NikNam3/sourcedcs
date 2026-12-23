'use strict';

// One strip's elements from its model (STATE-MODEL-PLAN-S3 Task 8; the approved mockup's layout): the ownership bar, the
// fixed tab, the fields that wrap with the route on its own line, the request button or CI, and the menu. Its clicks go to
// `on`; it knows no state and sends nothing.

import { element } from './element.js';

const classes = (...names) => names.filter(Boolean).join(' ');

/** A click that opens a popup: it stops here, or the strip's own click would take the keyboard from the popup. */
const opens = (node, open) => node.addEventListener('click', (e) => { e.stopPropagation(); open(); });

function makeDraggable(node, model, on) {
  node.draggable = true;
  node.addEventListener('dragstart', () => on.drag.dragStart(model.key));
  node.addEventListener('dragend', () => on.drag.dragEnd());
  node.addEventListener('dragover', (e) => {
    if (!on.drag.mayDrop(model.key)) return;
    e.preventDefault();
    node.dataset.over = 'true';
  });
  node.addEventListener('dragleave', () => { delete node.dataset.over; });
  node.addEventListener('drop', (e) => { e.preventDefault(); delete node.dataset.over; on.drag.drop(model.key); });
}

function fieldElement(f, on, model) {
  const name = classes('strip-field', f.tone, !f.text && !f.filed && 'is-empty', f.filed && 'is-filed');
  const node = element(f.writable ? 'button' : 'span', name, f.old ? '' : f.text || f.filed || f.label, f.tip);
  if (f.old) node.append(element('s', 'strip-old', f.old), element('span', '', f.text));
  node.dataset.fact = f.fact;
  if (f.writable) opens(node, () => on.field(model, f.fact, node));
  return node;
}

function routeElement({ now, text, writable }, on, model) {
  const node = element(writable ? 'button' : 'span', classes('strip-field', 'strip-route', !now && !text && 'is-empty'), '', 'route');
  if (now) node.append(element('b', '', now));
  if (text || !now) node.append(element('span', '', text || 'ROUTE'));
  node.dataset.fact = 'lateral';
  if (writable) opens(node, () => on.field(model, 'lateral', node));
  return node;
}

function tabElement(model) {
  const tab = element('div', 'strip-tab', '', model.sectorTip);
  tab.append(element('b', '', model.callsign), element('span', '', model.typeLine));
  if (model.received) tab.append(element('span', 'strip-received', model.received, 'Received code'));
  if (model.rules) tab.append(element('span', '', model.rules));
  if (model.sector) tab.append(element('span', '', model.sector));
  return tab;
}

function bodyElement(model, on) {
  const body = element('div', 'strip-body');
  if (model.proposed) body.append(element('span', 'strip-mark', model.proposed, 'proposed departure'));
  body.append(...model.fields.map(f => fieldElement(f, on, model)), ...model.marks.map(m => element('span', classes('strip-mark', m.tone), m.text, m.tip)));
  if (model.route) body.append(routeElement(model.route, on, model));
  if (model.remarks) body.append(element('span', 'strip-mark strip-remarks', model.remarks, 'remarks'));
  return body;
}

function actElement(model, on) {
  const act = element('div', 'strip-act');
  for (const r of model.requests) {
    const button = element('button', 'strip-request', r.label, r.tip);
    button.addEventListener('click', () => on.grant(model, r.id));
    act.append(button);
  }
  if (model.checkIn) {
    const button = element('button', 'strip-checkin', 'CI', 'on my frequency');
    button.addEventListener('click', () => on.checkIn(model));
    act.append(button);
  }
  return act;
}

/**
 * @param {object} model strip-model.js
 * @param {{ select, field, grant, checkIn, menu, drag? }} on what its clicks do; `drag`: strip-drag.js
 * @returns {HTMLElement}
 */
export function stripElement(model, on) {
  const node = element('div', classes('strip', model.dimmed && 'is-dimmed'));
  node.dataset.strip = model.key;
  const bar = element('span', classes('strip-bar', model.mine && 'is-mine'), '', model.holder ?? 'nobody');
  if (model.colour) bar.style.background = model.colour;
  const menu = element('button', 'strip-menu', '⋯', 'more');
  opens(menu, () => on.menu(model, menu));
  node.append(bar, tabElement(model), bodyElement(model, on), actElement(model, on), menu);
  node.addEventListener('click', () => on.select(model));
  if (on.drag) makeDraggable(node, model, on);
  return node;
}
