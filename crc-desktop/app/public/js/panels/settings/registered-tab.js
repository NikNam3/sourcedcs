'use strict';

// The settings a panel registers for itself (settings-registry.js), as rows. The PAR's are the only ones; the maps' have a table (maps-tab.js).

import { getSetting, setSetting } from '../../settings-registry.js';
import { onOffButton, valueButton } from '../../value-button.js';
import { element } from '../flight/element.js';
import { backButton, settingHeading, settingRow } from './parts.js';

const choicesOf = (f) => f.options.map(o => (Array.isArray(o) ? o[0] : o));

function control(f, changed) {
  const set = (v) => { setSetting(f.key, v); changed(); };
  const common = { read: () => getSetting(f.key), label: f.label ?? f.key, title: f.title };
  if (f.type === 'toggle') return onOffButton({ ...common, set });
  if (f.type === 'select') {
    const choices = choicesOf(f);
    const at = () => choices.findIndex(c => String(c) === String(getSetting(f.key)));
    return valueButton({ ...common, step: (by) => set(choices[at() < 0 ? 0 : (at() + by + choices.length) % choices.length]) });
  }
  const input = element('input', 'set-text'), draw = () => { input.value = getSetting(f.key); };
  input.type = 'number';
  for (const a of ['min', 'max', 'step']) if (f[a] !== undefined) input.setAttribute(a, f[a]);
  input.addEventListener('change', () => { set(input.value); draw(); });
  draw();
  return { element: input, draw };
}

/** @param {{ id: string, label: string, fields: object[] }} tab */
export function buildRegisteredTab({ label, fields }) {
  const controls = [], elements = [];
  const back = backButton(() => { for (const f of fields) setSetting(f.key, f.default); draw(); });
  const mark = () => { back.hidden = fields.every(f => getSetting(f.key) === f.default); };
  function draw() { controls.forEach(c => c.draw()); mark(); }
  fields.forEach((f, i) => {
    if (f.heading || i === 0) { const h = settingHeading(f.heading ?? label); if (i === 0) h.append(back); elements.push(h); }
    const c = control(f, mark);
    c.element.id = `set-${f.key}`;
    controls.push(c);
    elements.push(settingRow(f.label ?? f.key, [c.element], f.title));
  });
  mark();
  return { elements, show: draw };
}
