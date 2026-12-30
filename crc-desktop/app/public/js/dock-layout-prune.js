// A saved dock layout without the panels this build does not have (end review R4 M8). dockview's fromJSON throws on an
// unknown component and the whole saved layout was lost (H235's fallback); a cut panel (the FLIGHT STRIPS `efsp`, the
// Squawk C/S `calls`) now leaves the rest of the layout as it was. A leaf module: it imports nothing.
//
// The layout is dockview's serialized shape: `grid.root` a branch of branches and leaves (`{ type: 'leaf',
// data: { views, activeView, id }, size }`), `panels` by id (`contentComponent` names the component), optional
// `floatingGroups` / `popoutGroups` (`{ data, ... }`, or `{ grid, ... }` with several groups in it) and `activeGroup`.

/**
 * @param {object} layout the parsed layout (changed in place)
 * @param {Set<string>} known the component names this build can make
 * @returns {{ layout: object|null, dropped: string[] }} null when no known panel is left (the default layout applies).
 *   Anything that is not a layout of that shape comes back as it is, for dockview to refuse.
 */
export function pruneDockLayout(layout, known) {
  if (!layout || typeof layout !== 'object') return { layout: null, dropped: [] };
  const root = layout.grid && layout.grid.root;
  if (!root || root.type !== 'branch' || !Array.isArray(root.data) || !layout.panels || typeof layout.panels !== 'object') {
    return { layout, dropped: [] };
  }
  const isKnown = (id) => !!layout.panels[id] && known.has(layout.panels[id].contentComponent);
  const dropped = new Set();
  const removedGroups = new Set();

  // The group's views without the unknown ones; false when none is left.
  const keepGroup = (data) => {
    const views = Array.isArray(data.views) ? data.views : [];
    for (const id of views) if (!isKnown(id)) dropped.add(id);
    data.views = views.filter(isKnown);
    if (!data.views.includes(data.activeView)) data.activeView = data.views[0];
    if (data.views.length) return true;
    removedGroups.add(data.id);
    return false;
  };

  // A node with its empty leaves gone; null when nothing is left. A removed child's size goes to the child before it
  // (or the first one after it), so the branch's sizes still add up to what dockview saved.
  const pruneNode = (node) => {
    if (node.type === 'leaf') return node.data && keepGroup(node.data) ? node : null;
    if (!Array.isArray(node.data)) return node;
    const kept = [];
    let carry = 0;
    for (const child of node.data) {
      const k = pruneNode(child);
      const size = Number(child.size) || 0;
      if (!k && kept.length) kept[kept.length - 1].size = (Number(kept[kept.length - 1].size) || 0) + size;
      else if (!k) carry += size;
      else {
        if (carry) { k.size = (Number(k.size) || 0) + carry; carry = 0; }
        kept.push(k);
      }
    }
    if (!kept.length) return null;
    node.data = kept;
    return node;
  };

  const grid = pruneNode(root);
  for (const key of ['floatingGroups', 'popoutGroups']) {
    if (Array.isArray(layout[key])) layout[key] = layout[key].filter(g => (g?.grid?.root ? pruneNode(g.grid.root) : g?.data && keepGroup(g.data)));
  }
  for (const id of Object.keys(layout.panels)) if (!isKnown(id)) { dropped.add(id); delete layout.panels[id]; }
  const out = [...dropped];
  if (!grid) return { layout: null, dropped: out };
  if (removedGroups.has(layout.activeGroup)) delete layout.activeGroup;
  return { layout, dropped: out };
}
