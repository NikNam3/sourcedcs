// The popped-out windows of a saved dock layout, put back into the main window's grid. dock-popouts.js then pops them out
// again once the layout stands. Not left to dockview's own fromJSON: it adds the main window's place to a saved one (which
// is the screen's already), and a window that does not open takes its panels with it. This way a layout always loads, and
// what cannot pop out is simply in the main window. A leaf module: it imports nothing.

const leavesOf = (node) => (node?.type === 'leaf' ? [node] : Array.isArray(node?.data) ? node.data.flatMap(leavesOf) : []);
const viewsOf = (data) => (Array.isArray(data?.views) ? data.views : []);

/** A saved window's box (left, top, width, height), or null when it is not one. */
export function cleanBox(box) {
  if (!['left', 'top', 'width', 'height'].every(k => Number.isFinite(box?.[k]))) return null;
  const { left, top, width, height } = box;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

/**
 * @param {object} layout the parsed layout (changed in place): `popoutGroups` is `{ data: { views, activeView }, position,
 *   gridReferenceGroup }`, the last the grid group the panels came from, which dockview keeps empty and hidden
 * @returns {{ layout: object, popouts: { views: string[], active: string|undefined, box: object|null }[] }}
 */
export function dockPopouts(layout) {
  const groups = layout?.popoutGroups;
  if (!Array.isArray(groups)) return { layout, popouts: [] };
  delete layout.popoutGroups;
  const leaves = leavesOf(layout.grid?.root).filter(l => l.data);
  const popouts = [];
  for (const group of groups) {
    const views = viewsOf(group?.data);
    const leaf = leaves.find(l => l.data.id === group?.gridReferenceGroup) ?? leaves[0];
    if (!views.length || !leaf) continue;
    const { data } = leaf;
    if (!viewsOf(data).length) data.activeView = group.data.activeView;
    data.views = [...viewsOf(data), ...views];
    delete leaf.visible;
    popouts.push({ views, active: group.data.activeView, box: cleanBox(group.position) });
  }
  return { layout, popouts };
}
