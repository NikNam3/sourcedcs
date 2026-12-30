'use strict';

// Who takes which post of a team: everybody at most one, every post filled or nobody at all, the nearest first. Pure.
//   match(posts, free, etaOf)   { post: id } or null; `posts` [{ id, jackets }] · `free` [{ id, jacket }] · `etaOf(member, post)` ms to get there, Infinity: he does not
// Where the nearest one is the only one another post can have, they change places (augmenting paths): a team is found whenever there is one.

function match(posts, free, etaOf) {
  const may = Object.fromEntries(posts.map(p => [p.id, free.filter(m => p.jackets.includes(m.jacket)).map(m => ({ id: m.id, eta: etaOf(m, p) + p.jackets.indexOf(m.jacket) })).filter(x => Number.isFinite(x.eta)).sort((a, b) => a.eta - b.eta).map(x => x.id)]));
  const has = {}; // member: post
  const seat = (post, seen) => may[post].some((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    if (has[id] !== undefined && !seat(has[id], seen)) return false;
    has[id] = post;
    return true;
  });
  for (const { id } of [...posts].sort((a, b) => may[a.id].length - may[b.id].length)) if (!seat(id, new Set())) return null;
  return Object.fromEntries(Object.entries(has).map(([id, post]) => [post, id]));
}

module.exports = { match };
