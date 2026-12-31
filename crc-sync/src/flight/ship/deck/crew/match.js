'use strict';

// Who takes which post of a team: everybody at most one, every post filled or nobody at all. Pure.
//   match(posts, free, etaOf)   { post: id } or null; lastOf(posts, free, etaOf, has) when the last of such a team is there; `posts` [{ id, jackets }] · `free` [{ id, jacket }] · `etaOf(member, post)` ms to get there, Infinity: he does not
// The whole team is weighed, not one post after the other: the one whose last man is there first, and among those as quick the one that walks least in all (human, 2026-12-30: somebody crossed the whole deck past one who stood beside the jet).

const NEVER = 1e12;

/** The cheapest way to give every row a column of its own (Hungarian method): column of each row. `cost` rows by columns, no fewer columns than rows. */
function cheapest(cost, columns) {
  const rowOf = new Array(columns + 1).fill(-1), u = new Array(cost.length).fill(0), v = new Array(columns + 1).fill(0);
  for (let row = 0; row < cost.length; row++) {
    const least = new Array(columns).fill(Infinity), from = new Array(columns).fill(columns), seen = new Array(columns + 1).fill(false);
    let at = columns;
    rowOf[columns] = row;
    while (rowOf[at] !== -1) {
      seen[at] = true;
      const r = rowOf[at];
      let by = Infinity, next = -1;
      for (let c = 0; c < columns; c++) {
        if (seen[c]) continue;
        const m = cost[r][c] - u[r] - v[c];
        if (m < least[c]) { least[c] = m; from[c] = at; }
        if (least[c] < by) { by = least[c]; next = c; }
      }
      for (let c = 0; c <= columns; c++) if (seen[c]) { u[rowOf[c]] += by; v[c] -= by; } else if (c < columns) least[c] -= by;
      at = next;
    }
    while (at !== columns) { rowOf[at] = rowOf[from[at]]; at = from[at]; }
    rowOf[columns] = -1;
  }
  const out = [];
  for (let c = 0; c < columns; c++) if (rowOf[c] !== -1) out[rowOf[c]] = c;
  return out;
}

function match(posts, free, etaOf) {
  if (posts.length > free.length) return null;
  const etas = posts.map(p => free.map((m) => { const as = p.jackets.indexOf(m.jacket), eta = as < 0 ? Infinity : etaOf(m, p) + as; return Number.isFinite(eta) ? eta : NEVER; }));
  const within = (most) => { const has = cheapest(etas.map(row => row.map(x => (x <= most ? x : NEVER))), free.length); return has.every((c, i) => etas[i][c] <= most) ? has : null; };
  const all = [...new Set(etas.flat())].filter(x => x < NEVER).sort((a, b) => a - b);
  let low = 0, high = all.length - 1, best = high < 0 ? null : within(all[high]);
  if (!best) return posts.length ? null : {};
  while (low < high) { const mid = (low + high) >> 1, has = within(all[mid]); if (has) { best = has; high = mid; } else low = mid + 1; }
  return Object.fromEntries(posts.map((p, i) => [p.id, free[best[i]].id]));
}

const lastOf = (posts, free, etaOf, has) => Math.max(0, ...posts.map(p => etaOf(free.find(m => m.id === has[p.id]), p)));

module.exports = { match, lastOf };
