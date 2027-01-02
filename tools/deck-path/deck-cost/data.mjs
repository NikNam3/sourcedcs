// node data.mjs <repo> <directory>...   the decks of lift-locks plans, for the page and the test
import fs from 'node:fs'; import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);
export function decksOf(repo, dirs, digits = 1) {
  const D = `${repo}/crc-sync/src/flight/ship/deck`, plan = require(`${D}/plans/nimitz.js`), { standsOver } = require(`${D}/opening.js`), over = (p) => Object.keys(plan.elevators).find(no => standsOver({ plan }, no, p)) ?? null, WORD = { LAUNCH: 'Launch', RECOVERY: 'Recovery', BOTH: 'Both' }, r1 = (x) => +x.toFixed(digits);
  return { lifts: Object.entries(plan.elevators).map(([no, e]) => ({ no, on: e.opening })), decks: dirs.flatMap((dir, k) => fs.readdirSync(dir).filter(f => f.endsWith('.json')).map((f) => {
    const d = JSON.parse(fs.readFileSync(`${dir}/${f}`)), [, a, b] = f.split('-'), places = d.places.map(({ type, f: x, r, h, no, after, round }) => ({ no, type, f: r1(x), r: r1(r), h: Math.round(h), after, round, over: over({ type, f: x, r, h }) })), jets = d.start.map(({ id, type, f: x, r, h }) => ({ id, type, f: r1(x), r: r1(r), h: Math.round(h), over: over({ type, f: x, r, h }) }));
    const last = {}; for (const t of [...d.tows].sort((p, q) => p.callS - q.callS)) last[t.id] = t; const below = new Set(d.below.map(x => x.id));
    const goals = Object.fromEntries(jets.map((j) => { if (below.has(j.id)) return [j.id, null]; const p = last[j.id]?.to ?? j; return [j.id, places.filter(q => q.type === j.type).sort((m, n) => Math.hypot(m.f - p.f, m.r - p.r) - Math.hypot(n.f - p.f, n.r - p.r))[0].no]; })), seen = new Set();
    const list = [...d.tows].sort((p, q) => p.callS - q.callS).map((t) => { const key = t.isAside && !seen.has(t.id) ? `${t.id}:off` : t.id; seen.add(t.id); return key; });
    return { name: `${WORD[a]} to ${WORD[b]}`, set: `Layout ${'AB'[k]}, ${d.noLift.length ? `elevator ${d.noLift.join(' and ')} locked` : 'none locked'}`, noLift: d.noLift, jets, places, goals, list, plannerS: d.endS };
  })) };
}
