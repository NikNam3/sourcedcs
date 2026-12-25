// The popped-out windows of a saved dock layout, put back into the main window's grid. dock-popouts.js then pops them out
// again once the layout stands. Not left to dockview's own fromJSON: it adds the main window's place to a saved one (which
// is the screen's already), and a window that does not open takes its panels with it. This way a layout always loads, and
// what cannot pop out is simply in the main window. A leaf module: it imports nothing.

const leavesOf = (node) => (node?.type === 'leaf' ? [node] : Array.isArray(node?.data) ? node.data.flatMap(leavesOf) : []);
/** A window's groups as splits: a group `{ views, active, size }`, or `{ row, children, size }`, `row` side by side; null without panels. */
function splitsOf(node, row) {
  const size = Number(node?.size) || 1;
  if (node?.type === 'leaf') {
    const views = viewsOf(node.data);
    return views.length ? { views, active: node.data.activeView, size } : null;
  }
  const children = (Array.isArray(node?.data) ? node.data : []).map(child => splitsOf(child, !row)).filter(Boolean);
  if (children.length < 2) return children.length ? { ...children[0], size } : null;
  return { row, children, size };
}

/** Every panel of a window's splits, group after group. */
export const splitViews = (split) => split.views ?? split.children.flatMap(splitViews);

const viewsOf = (data) => (Array.isArray(data?.views) ? data.views : []);

/** A saved window's box (left, top, width, height), or null when it is not one. */
export function cleanBox(box) {
  if (!['left', 'top', 'width', 'height'].every(k => Number.isFinite(box?.[k]))) return null;
  const { left, top, width, height } = box;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

/**
 * @param {object} layout the parsed layout (changed in place): each of `popoutGroups` has a `position`, a `gridReferenceGroup` (the
 *   grid group the panels came from, which dockview keeps empty and hidden) and its panels: one group as `data: { views, activeView }`,
 *   several as `grid: { root, orientation }`
 * @returns {{ layout: object, popouts: { splits: object, box: object|null }[] }} `splits` as splitsOf has them
 */
export function dockPopouts(layout) {
  const groups = layout?.popoutGroups;
  if (!Array.isArray(groups)) return { layout, popouts: [] };
  delete layout.popoutGroups;
  const leaves = leavesOf(layout.grid?.root).filter(l => l.data);
  const popouts = [];
  for (const group of groups) {
    const splits = group?.grid ? splitsOf(group.grid.root, group.grid.orientation === 'HORIZONTAL') : splitsOf({ type: 'leaf', data: group?.data });
    const leaf = leaves.find(l => l.data.id === group?.gridReferenceGroup) ?? leaves[0];
    if (!splits || !leaf) continue;
    const views = splitViews(splits);
    const { data } = leaf;
    if (!viewsOf(data).length) data.activeView = splits.active ?? views[0];
    data.views = [...viewsOf(data), ...views];
    delete leaf.visible;
    popouts.push({ splits, box: cleanBox(group.position) });
  }
  return { layout, popouts };
}
