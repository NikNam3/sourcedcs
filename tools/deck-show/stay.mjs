// node stay.mjs: the four catapult crews off (no jet assigned, not allowed to operate), then the ring, then watch for a minute where the four go. Switches them on again.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const men = await some(s, 4);
const had = [];
try {
  for (let c = 0; c < 4; c++) {
    const a = await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`), b = await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`);
    had[c] = Number(/has (\d+)/.exec(a)?.[1] ?? 0);
    console.log('catapult', c + 1, '|', a, '|', b);
  }
  await s.note('catapult crews OFF. The four with crates walk into a ring: then watch them for a minute', 20);
  const goal = [];
  for (const [i, m] of men.entries()) { const a = i * 90; goal[i] = s.spot(1.2 * Math.cos((a * Math.PI) / 180), 1.2 * Math.sin((a * Math.PI) / 180)); await s.walk(m.k, goal[i], a + 180); }
  const t0 = Date.now(); let formed = 0, last = '';
  while (Date.now() - t0 < 180000 && (!formed || Date.now() - formed < 60000)) {
    const all = await s.men(), off = men.map((m, i) => Math.hypot(all[m.k].f - goal[i][0], all[m.k].r - goal[i][1]).toFixed(0)).join(' ');
    if (!formed && off.split(' ').every(d => +d < 1)) { formed = Date.now(); await s.note('RING formed: watch for one minute', 60); }
    if (off !== last) console.log(((Date.now() - t0) / 1000).toFixed(0), 's, metres from their places:', off);
    last = off; await nap(1000);
  }
  console.log(formed ? 'formed' : 'never formed', 'at the end', last);
} finally {
  for (let c = 0; c < 4; c++) console.log('on again', c + 1, await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`), had[c] ? await s.hook(`return S.d.assign(${s.ids.obj},${c},${had[c]},1)`) : '');
}
process.exit(0);
