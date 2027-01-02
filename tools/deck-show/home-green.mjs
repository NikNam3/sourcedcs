// node home-green.mjs: the four holdback men back to their places in DCS's crew.lua. A man's catapult is his six in the crew list (as launch.js takes it).
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
const HOME = { 1: [67.88, 8.04], 2: [66.96, 5.16], 3: [-18.58, -17.48], 4: [-44.98, -35.21] };
const greens = async () => (await s.men()).filter(m => m.name === 'green_hbb');
const mine = (await greens()).map(m => ({ k: m.k, cat: Math.floor((m.k - 26) / 6) + 1 }));
console.log(JSON.stringify(mine));
if (new Set(mine.map(m => m.cat)).size !== 4 || mine.some(m => m.cat > 4)) throw new Error('crew order not as expected');
for (const m of mine) await s.walk(m.k, HOME[m.cat], 0);
for (let n = 0; n < 60; n++) {
  const all = await s.men(), off = mine.map(m => Math.hypot(all[m.k].f - HOME[m.cat][0], all[m.k].r - HOME[m.cat][1]));
  if (off.every(d => d < 1.5)) { console.log('all four home'); break; }
  if (n % 10 === 9) console.log(off.map(d => d.toFixed(0)).join(' '), 'm to go');
  await nap(3000);
}
const end = await s.men(); console.log(mine.map(m => `cat ${m.cat}: ${end[m.k].f} ${end[m.k].r}`).join(' | '));
process.exit(0);
