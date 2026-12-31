// node suggest.cjs <crc-sync> <areas.json> <set> <seed> <seconds> <out.json> [Hornets,Tomcats,E-2s,S-3s]   the best filling of so many seconds, and who gets out in which round: 1 at once, 2 when those have left, …
const [CRC, file, set, seed, seconds, out, jets = '15,8,2,1'] = process.argv.slice(2), fs = require('fs'), plan = require(`${CRC}/src/flight/ship/deck/plans/nimitz.js`), { fill, isTugged } = require('./fill.cjs')(CRC), W = require(`${CRC}/src/flight/ship/deck/way.js`);
let s = Number(seed) >>> 0 || 1; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
const wing = ['FA18', 'F14', 'E2', 'S3'].flatMap((t, i) => Array(Number(jets.split(',')[i])).fill(t)), F = 'DEV/sourcedcs-event-fixes/crc-sync/src/flight/ship/deck/', lines = require(`${F}plans/nimitz.js`), { isInLandingArea } = require(`${F}geometry.js`), // the painted foul lines, until that branch is merged
  isFoul = (p) => set !== 'LAUNCH' && isInLandingArea(lines, p), areas = JSON.parse(fs.readFileSync(file)).sets[set].areas, b = fill({ plan, areas, wing, isFoul, rnd, tries: Infinity, until: performance.now() + seconds * 1000 });
const to = { LAUNCH: [-20, 0, 0], RECOVERY: [40, 2, 180], BOTH: [-20, 4, 0] }[set], goal = { f: to[0], r: to[1], h: to[2] };
const isOut = (p, others) => isTugged(plan, p, others) && [goal, { ...goal, h: goal.h + 180 }].some(g => W.findWay({ plan, from: { f: p.f, r: p.r, h: p.h }, to: g, type: p.type, others, towed: [], isShut: () => false, effort: { left: 400_000 } }));
/** Marks the round in which each gets out; those that never do. */
function rounds(places) { const left = new Set(places); for (let n = 1; left.size; n += 1) { const out = [...left].filter(p => isOut(p, [...left].filter(q => q !== p))); if (!out.length) break; for (const p of out) { p.round = n; left.delete(p); } } return [...left]; }
// who never gets out does not stand there: one at a time gives up its place, the one that frees most of the others
for (let shut = rounds(b.places); shut.length; shut = rounds(b.places)) { const best = shut.map(p => ({ p, n: rounds(shut.filter(q => q !== p)).length })).sort((x, y) => x.n - y.n)[0].p; b.places.splice(b.places.indexOf(best), 1); b.cost += 100; }
b.cost += b.places.reduce((n, p) => n + (p.round - 1) * 1.5, 0);
fs.writeFileSync(out, JSON.stringify(b)); console.log(set, seed, 'cost', b.cost.toFixed(1), 'on deck', b.places.length, 'elevators', b.places.filter(p => p.on).map(p => p.on).sort().join(''), 'yellow', b.places.filter(p => p.isSpare).length, 'rounds', b.places.map(p => p.round).sort().join(''));
