// node wand.mjs: catapult crew 2 (number 1 of 0-3) gets the cold AI Hornet 310 and permission for 90 s: does its director light both wands? Then the jet is taken back.
import { rig } from './features/machines.mjs';
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const ship = s.ids.obj, cat = 1;
const jet = await s.mission('local w=Unit.getByName("CRCDECK-CVN72-310") local o={} if w then o.id=w.id_ o.players={} for side=0,2 do for _,q in ipairs(coalition.getPlayers(side)) do o.players[#o.players+1]=q:getName() end end end return net.lua2json(o)');
console.log('jet', JSON.stringify(jet));
if (!jet.id) throw new Error('no cold AI jet 310 on deck');
for (let c = 0; c <= 4; c++) console.log(c, await s.hook(`return S.d.assign(${ship},${c},0,0)`));
const homes = await s.men(), boxes = [];
try {
  const pick = ['yellow-00', 'yellow-02', 'white1'].map(n => homes.find(m => m.name === n)).filter(Boolean);
  for (const [i, m] of pick.entries()) {
    const box = await rig(s, `over${i}`, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r], { base: 'Soldier M4' });
    await s.hook(`S.over("over${i}",{id=${box.id},man=${m.k},ship=${ship},lower=${(box.lower - 3).toFixed(2)}}) return "marked"`);
  }
  await s.note('WANDS: men under WHITE BOXES at the bow: does anyone hold LIT yellow wands?', 180);
  console.log(await s.hook(`return S.d.assign(${ship},${cat},${jet.id},1)`));
  console.log(await s.hook(`return S.d.crew(${ship},${cat},1)`));
  await nap(180000);
} finally {
  await s.clear(await s.men());
  console.log(await s.hook(`return S.d.assign(${ship},${cat},0,1)`));
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${ship},${c},1)`);
  await s.note('Jet taken back from the catapult', 8);
}
process.exit(0);
