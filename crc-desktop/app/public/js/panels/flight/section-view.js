'use strict';

// The list of strips (STATE-MODEL-PLAN-S3 Task 8): a heading per section (or per runway end of one), its strips under it.
// Keyed by strip and by heading (never by its text: two fields may have a runway 05): a strip whose model did not change
// keeps its element, so the focus, the scroll and an
// open popup's anchor survive a change elsewhere. A replaced strip gives the focus to the same field of the new one.

import { windowOf } from '../../windows.js';
import { element } from './element.js';
import { runwayName } from './runway-names.js';
import { stripElement } from './strip-view.js';

const headingText = (row, several) => [several && row.name, row.section.toUpperCase(), row.group && runwayName(row.group)].filter(Boolean).join(' ');

/** The children of `parent` become `nodes`, moving only what is not in place. */
function arrange(parent, nodes) {
  nodes.forEach((node, i) => { if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null); });
  for (const extra of [...parent.children].slice(nodes.length)) extra.remove();
}

/** The focus was in `old`: give it to what stands at the same place in `node`. */
function keepFocus(old, node) {
  const active = windowOf(old).document.activeElement;
  if (!active || !old.contains(active)) return;
  const same = active.dataset.fact ? node.querySelector(`[data-fact="${active.dataset.fact}"]`) : node.querySelector(`.${active.className}`);
  if (same) same.focus();
}

/** @param {HTMLElement} list @param {object} on strip-view.js's */
export function createSectionView(list, on) {
  let drawn = new Map(); // strip key -> { sig, node }
  let headings = new Map(); // bay, section and group -> node

  /**
   * @param {object[]} rows strip-rows.js
   * @param {(row) => object} modelOf strip-model.js
   * @param {(strip) => boolean} isSelected
   */
  return function render(rows, modelOf, isSelected) {
    const several = new Set(rows.map(r => r.bay)).size > 1;
    const next = new Map();
    const nextHeadings = new Map();
    const replaced = [];
    const nodes = rows.flatMap(row => {
      const text = headingText(row, several);
      const key = [row.bay, row.section, row.group].join(' ');
      const old = headings.get(key);
      const heading = old?.textContent === text ? old : element('div', 'strips-section', text);
      nextHeadings.set(key, heading);
      return [heading, ...row.strips.map(s => {
        const model = modelOf(s);
        const sig = JSON.stringify(model);
        const was = drawn.get(s.key);
        const entry = was?.sig === sig ? was : { sig, node: stripElement(model, on) };
        if (was && entry !== was) replaced.push([was.node, entry.node]);
        entry.node.dataset.selected = String(isSelected(s));
        next.set(s.key, entry);
        return entry.node;
      })];
    });
    for (const [old, node] of replaced) if (old.parentNode === list) { old.replaceWith(node); keepFocus(old, node); }
    arrange(list, nodes);
    drawn = next;
    headings = nextHeadings;
  };
}
