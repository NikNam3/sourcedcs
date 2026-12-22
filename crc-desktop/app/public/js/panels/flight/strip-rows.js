'use strict';

// Which strips stand where (STATE-MODEL-PLAN-S3 Task 7; docs/wip/DES-STATE-MODEL.md §6.1): per hat its sections in the
// facility file's order, an empty one too; inside a section the Facility's own order (a drag) and behind it the server's
// sort key. The server decided the section, the group and the key (crc-sync src/flight/sections.js). A flight that two
// hats of this session list stands in both (H280). Pure.

const by = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const last = (n) => n ?? Infinity;

/** @returns {(a, b) => number} the order inside a section */
function ordering(held) {
  const at = new Map((held ?? []).map((key, i) => [key, i]));
  return (a, b) => (held && last(at.get(a.key)) !== last(at.get(b.key)) ? by(last(at.get(a.key)), last(at.get(b.key)))
    : by(last(a.order), last(b.order)) || by(a.sortKey, b.sortKey));
}

/** The strips of one section by group, the named groups in order, the strips of none behind them. */
function grouped(strips) {
  const groups = [...new Set(strips.map(s => s.group))].sort((a, b) => (a === null) - (b === null) || by(a, b));
  if (groups.length <= 1) return [{ group: null, strips }];
  return groups.map(group => ({ group, strips: strips.filter(s => s.group === group) }));
}

/**
 * @param {object} q
 * @param {string[]} q.hats
 * @param {(hat: string) => string[]} q.sectionsOf
 * @param {{ records: { id }[], sectionAt: (id, hat) => object|null, orderAt: (id, hat) => number|null }} q.store
 * @param {string[]|null} q.held the strip keys in the order to keep (the pointer is over the list), or null
 * @returns {{ hat: string, section: string, group: string|null, strips: { id, hat, key }[] }[]}
 */
export function stripRows({ hats, sectionsOf, store, held }) {
  const order = ordering(held);
  return hats.flatMap(hat => {
    const strips = store.records.map(({ id }) => ({ id, hat, key: `${id}@${hat}`, order: store.orderAt(id, hat), ...store.sectionAt(id, hat) }));
    return sectionsOf(hat).flatMap(section => grouped(strips.filter(s => s.section === section).sort(order))
      .map(g => ({ hat, section, group: g.group, strips: g.strips.map(({ id, key }) => ({ id, hat, key })) })));
  });
}
