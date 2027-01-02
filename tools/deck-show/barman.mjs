// node barman.mjs [F]: walks the nearest taxi shirt to stand 0.25 m beyond the aft end (the one he pulls) of the lying tow bar (barend.mjs), facing forward.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const f = Number(process.argv[2] ?? -40 - 2.49 - 0.25), r = 4;
const m = (await s.men()).filter(x => /^(yellow|brown)/.test(x.name)).sort((a, b) => Math.hypot(a.f - f, a.r - r) - Math.hypot(b.f - f, b.r - r))[0];
await s.walk(m.k, [f - 3, r + 1.5], 0); await nap(Math.max(3000, Math.hypot(m.f - f + 3, m.r - r - 1.5) / 1.5 * 1000 + 2000));
await s.walk(m.k, [f, r], 0); await nap(7000);
const p = (await s.men())[m.k];
console.log(m.name, p.f.toFixed(2), p.r.toFixed(2), 'wanted', f.toFixed(2), r);
await s.note('A man now stands at the AFT end of the tow bar. Right place, too close, or too far?', 30);
process.exit(0);
