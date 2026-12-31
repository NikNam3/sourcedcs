'use strict';

// The deck chief: which job begins now, and who does it. Pure. Two queues, as in an operating system: what is urgent at once by its rank, everything else by the latest time it can still begin
// (least slack first; of those within the same three minutes the one a free tractor or man is nearest to). That time never moves, so whatever has waited long comes to the front: nothing starves behind work that came later.
//   schedule({ needs, people, tools, waiting }, etaOf, now)   { give: [{ need, tools: { what: id } }], begin: [{ need, posts: { post: id }, tools: { what: id } }], late: [{ need, why, at }], heldFor }
//   waiting  [Need] the jobs that have their people but no vehicle yet, `openedAt` since when: `give` is what comes to them
//   Need     { id, kind, openedAt, dueAt, notBefore, isFirst, isNow, frees: [need id] }   `dueAt` when it has to be done, null: as its kind says · `frees` those that cannot begin before this one is done: it is as urgent as they are, and they wait
//   people   [{ id, jacket, until, isStandby, lane }]   `until` null: free, else about when; Infinity: nobody knows · tools [{ id, what, until, isStandby }]
//   etaOf(person or tool, need, post, tools)   ms; `tools` { what: id } those of the team, Infinity: he does not get there
// - A job gets everybody and everything at once or nobody: two half teams would wait for each other for ever. One exception, `later` in kinds.js: a tow gets its people first, and only a team that waits may take a tractor; at most three wait.
// - The first job that finds too few keeps those it will have: smaller ones may take them only when they are done before it could begin (backfilling). So a big one is never put off by many small ones.
// - One tractor stays free or on standby for a landing (CV NATOPS 7.4.6); so many people stay out of the lane NOW while planned work waits.

const { KINDS } = require('./kinds.js');
const { match, lastOf } = require('./match.js');

const BAND_MS = 3 * 60_000;
const SPARE = Object.freeze({ TRACTOR: 1 }), KEEP = Object.freeze({ YELLOW: 1, OTHER: 3 }), MOST_WAITING = 3, MOST_RANK_FREE = 1; // a crash and the crews of launch and landing take whom they need

const isNow = (need, by, seen = []) => KINDS[need.kind].lane === 'NOW' || need.isNow === true || (need.frees ?? []).some(id => by[id] && !seen.includes(id) && isNow(by[id], by, [...seen, id]));
/** The last moment it can begin, or that of what waits for it. */
function latestOf(need, by, seen = []) {
  const k = KINDS[need.kind], own = (need.dueAt ?? need.openedAt + k.dueMs) - k.workMs;
  return Math.min(own, ...(need.frees ?? []).filter(id => by[id] && !seen.includes(id)).map(id => latestOf(by[id], by, [...seen, id]) - k.workMs));
}
const rankOf = (need) => KINDS[need.kind].rank ?? 9;

function ordered(needs, nearOf = () => 0) {
  const by = Object.fromEntries(needs.map(n => [n.id, n])), all = needs.map(need => ({ need, isUrgent: isNow(need, by), latest: latestOf(need, by) }));
  for (const x of all) { x.band = x.isUrgent ? x.latest : Math.floor(x.latest / BAND_MS); x.near = x.isUrgent ? 0 : nearOf(x.need); }
  return all.sort((a, b) => b.isUrgent - a.isUrgent || (a.isUrgent ? rankOf(a.need) - rankOf(b.need) : Boolean(b.need.isFirst) - Boolean(a.need.isFirst)) || a.band - b.band || a.near - b.near || a.latest - b.latest || a.need.openedAt - b.need.openedAt || (a.need.id < b.need.id ? -1 : 1));
}

/** What it needs to begin. */
const begunWith = (kind) => (KINDS[kind].later ? { ...KINDS[kind], tools: [] } : KINDS[kind]);

/** Everybody and everything for it out of those: the tractor and the people that are ready there first; or what is short. */
function teamOf(need, people, tools, etaOf) {
  const { tools: [what], posts } = begunWith(need.kind);
  let best = null;
  for (const t of what ? tools.filter(x => x.what === what).map(x => ({ id: x.id, eta: etaOf(x, need, null) })).sort((a, b) => a.eta - b.eta) : [null]) {
    if (best && t.eta >= best.last) break;
    const has = t ? { [what]: t.id } : {}, eta = (m, p) => etaOf(m, need, p, has), team = match(posts, people, eta);
    if (!team) return { short: 'PEOPLE' };
    const last = Math.max(t?.eta ?? 0, lastOf(posts, people, eta, team));
    if (!best || last < best.last) best = { posts: team, tools: has, last };
  }
  return best ?? { short: what };
}

const groupOf = (m) => (m.jacket === 'YELLOW' ? 'YELLOW' : 'OTHER');
/** Whether planned work would be left without the few that are its own. */
function takesLast(ids, people) {
  return Object.entries(KEEP).some(([g, n]) => { const mine = people.filter(m => groupOf(m) === g); return mine.some(m => ids.has(m.id)) && mine.filter(m => !ids.has(m.id) && (m.until === null || m.lane === 'PLANNED')).length < n; });
}

/** When it will have all it needs, and whom: those at work come free one after the other. */
function heldFor(need, people, tools, etaOf, now) {
  const times = [...new Set([...people, ...tools].map(x => x.until).filter(t => t !== null && Number.isFinite(t)))].sort((a, b) => a - b);
  for (const at of times) {
    const by = (x) => x.until === null || x.until <= at, team = teamOf(need, people.filter(by), tools.filter(by), etaOf);
    if (!team.short) return { need: need.id, at: Math.max(at, now), ids: new Set([...Object.values(team.posts), ...Object.values(team.tools)]) };
  }
  return null;
}

/** The teams that wait get the free vehicle that is there first; those as urgent in the order they came. */
function givenTo(waiting, needs, tools, etaOf) {
  const by = Object.fromEntries([...needs, ...waiting].map(n => [n.id, n])), taken = new Set(), give = [];
  for (const { need, isUrgent } of waiting.map(n => ({ need: n, isUrgent: isNow(n, by) })).sort((a, b) => b.isUrgent - a.isUrgent || a.need.openedAt - b.need.openedAt)) {
    const [what] = KINDS[need.kind].tools, left = tools.filter(t => t.what === what && !taken.has(t.id) && (t.until === null || t.isStandby));
    if (!isUrgent && left.length <= (SPARE[what] ?? 0)) continue;
    const best = left.filter(t => t.until === null || isUrgent).map(t => ({ id: t.id, eta: etaOf(t, need, null) })).filter(x => Number.isFinite(x.eta)).sort((a, b) => a.eta - b.eta)[0];
    if (best) { give.push({ need: need.id, tools: { [what]: best.id } }); taken.add(best.id); }
  }
  return { give, taken };
}

function schedule({ needs, people, tools, waiting = [] }, etaOf, now) {
  const { give, taken } = givenTo(waiting, needs, tools, etaOf), begin = [], late = [], isPlannedWaiting = needs.some(n => KINDS[n.kind].lane === 'PLANNED'), blocked = new Set(needs.flatMap(n => n.frees ?? []));
  let held = null, teams = waiting.length - give.length;
  const nearOf = (need) => { const [what] = KINDS[need.kind].tools; return Math.min(...(what ? tools.filter(t => t.what === what) : people).filter(x => x.until === null).map(x => etaOf(x, need, null)), Number.MAX_SAFE_INTEGER); };
  for (const { need, isUrgent, latest } of ordered(needs, nearOf).filter(({ need }) => (need.notBefore ?? 0) <= now && !blocked.has(need.id))) {
    const k = begunWith(need.kind);
    if (k.later && teams >= MOST_WAITING) continue;
    const isThere = (x) => !taken.has(x.id) && (x.until === null || (isUrgent && x.isStandby && !k.isStandby));
    const mayUse = (x) => !held?.ids.has(x.id) || now + k.workMs <= held.at;
    const free = people.filter(m => isThere(m) && mayUse(m)), spare = (what) => tools.filter(t => t.what === what && !taken.has(t.id) && (t.until === null || t.isStandby)).length;
    const isShort = !isUrgent && k.tools.find(what => spare(what) <= (SPARE[what] ?? 0));
    let team = isShort ? { short: isShort } : teamOf(need, free, tools.filter(t => isThere(t) && mayUse(t)), etaOf);
    if (!team.short && isUrgent && rankOf(need) > MOST_RANK_FREE && isPlannedWaiting && takesLast(new Set(Object.values(team.posts)), people.filter(m => !taken.has(m.id)))) team = { short: 'PEOPLE' };
    if (!team.short && k.more && (k.lane === 'NOW' || need.isFirst || !needs.some(n => n.id !== need.id && !begin.some(b => b.need === n.id) && KINDS[n.kind].lane === 'PLANNED'))) { // whoever is free and not kept for another; planned work that waits needs them more
      const has = new Set(Object.values(team.posts)), others = free.filter(m => !has.has(m.id) && m.until === null && k.more.jackets.includes(m.jacket)).map(m => ({ m, eta: etaOf(m, need, k.posts[0]) })).filter(x => Number.isFinite(x.eta)).sort((a, b) => a.eta - b.eta).slice(0, k.more.most);
      others.forEach(({ m }, i) => { team.posts[`${k.more.id}${i + 2}`] = m.id; });
    }
    if (!team.short) { begin.push({ need: need.id, posts: team.posts, tools: team.tools }); if (k.later) teams += 1; for (const id of [...Object.values(team.posts), ...Object.values(team.tools)]) taken.add(id); continue; }
    held ??= heldFor(need, people.filter(m => !taken.has(m.id)), tools.filter(t => !taken.has(t.id)), etaOf, now);
    if (latest <= now) late.push({ need: need.id, why: team.short, at: held?.need === need.id ? held.at : null });
  }
  return { give, begin, late, heldFor: held && { need: held.need, at: held.at } };
}

const FIRST_MS = 60_000, MOST_MS = 10 * 60_000;
/** A job that was broken off is tried again later each time; from the third time on HANDLER sees it. */
const againAfter = (tries, now) => ({ notBefore: now + Math.min(MOST_MS, FIRST_MS * 2 ** Math.max(0, tries - 1)), isForHandler: tries >= 3 });

module.exports = { schedule, ordered, againAfter };
