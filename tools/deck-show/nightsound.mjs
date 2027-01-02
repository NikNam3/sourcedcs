// node nightsound.mjs: at once, two crew with white boxes walk to and fro (night lights, P11); when the human is in a jet, whistle and shouts for them alone (A02), then a call on 305.000 AM (A06). Both repeat.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const FILE = id => JSON.stringify(`l10n/DEFAULT/sdcs_${id}.ogg`);
const men = (await s.men()).filter(m => m.f !== undefined).sort((a, b) => Math.hypot(a.f, a.r + 2) - Math.hypot(b.f, b.r + 2)).slice(0, 2);
for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
try {
  for (const [i, m] of men.entries()) {
    const box = await rig(s, `over${i}`, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r], { base: 'Soldier M4' });
    await s.hook(`S.over("over${i}",{id=${box.id},man=${m.k},ship=${s.ids.obj},lower=${(box.lower - 3).toFixed(2)}}) return "marked"`);
  }
  const who = () => s.mission('local o={} for side=0,2 do for _,w in ipairs(coalition.getPlayers(side)) do o[#o+1]={name=w:getName(),id=w:getID()} end end return net.lua2json({o=o})');
  await s.note('NIGHT: two men under white boxes walk to and fro: any wands or lights on them?\nSOUND: get into a jet when you like', 30);
  let played = 0, side = 0;
  for (let end = Date.now() + 420000; Date.now() < end && played < 3;) {
    side = 1 - side; for (const [i, m] of men.entries()) await s.walk(m.k, [side * 8, -2 + i * 3], side ? 0 : 180);
    const p = Object.values((await who()).o ?? {})[0];
    if (!p) { await nap(9000); continue; }
    console.log('player in', p.name);
    await s.note('ONLY YOU: whistle, "Clear!", "Get back!"', 10);
    for (const id of ['whistle', 'clear', 'back']) { await s.mission(`trigger.action.outSoundForUnit(${p.id},${FILE(id)}) return net.lua2json({})`); await nap(3000); }
    await s.note('RADIO: tune 305.000 AM, "Stand clear of the catapults" comes every 12 s', 40);
    for (let n = 0; n < 3; n++) {
      await s.mission(`local q=u:getPoint() trigger.action.radioTransmission(${FILE('launch')},{x=q.x,y=q.y+25,z=q.z},radio.modulation.AM,false,305000000,100) return net.lua2json({})`); await nap(12000); }
    played++;
  }
  console.log('sound played', played, 'times');
} finally {
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
  await s.clear(await s.men()); console.log('crews on again');
}
process.exit(0);
