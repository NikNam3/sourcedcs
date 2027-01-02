// node armtow.mjs: W04, a parked Hornet is put on deck bare, then made again with two Sidewinders and a centre tank. B01, then a tow bar rolls with two shirts walking it, in two arrangements.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const gone = n => s.mission(`local g=Group.getByName("${n}") if g then g:destroy() end local o=StaticObject.getByName("${n}") if o then o:destroy() end return net.lua2json({})`);
const jet = async pylons => {
  await s.mission(`local q=u:getPoint()
local function p(t) t.x,t.y,t.alt,t.alt_type,t.speed_locked,t.ETA,t.ETA_locked,t.formation_template=q.x,q.z,20,"BARO",true,0,true,"" t.task={id="ComboTask",params={tasks={}}} return t end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="SHOW-arm",task="Nothing",uncontrolled=true,hidden=true,x=q.x,y=q.z,route={points={p({speed=70,type="TakeOffParking",action="From Parking Area",linkUnit=u:getID(),helipadId=u:getID()})}},
units={{name="SHOW-arm-1",type="FA-18C_hornet",skill="High",x=q.x,y=q.z,alt=20,alt_type="BARO",speed=70,heading=0,onboard_num="312",payload={pylons={${pylons}},fuel=0,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
  await nap(1500);
  await s.mission('local g=Group.getByName("SHOW-arm") if g then g:getController():setCommand({id="Start",params={}}) end return net.lua2json({})');
  return s.mission('local w=Unit.getByName("SHOW-arm-1") if not w then return net.lua2json({}) end local f,r=F(w:getPoint()) return net.lua2json({f=f,r=r})');
};
const AIM9 = '{CLSID="{6CEB49FC-DED8-4DED-B053-E1F033FF72D3}"}';
try {
  // weapons
  await gone('SHOW-arm'); await nap(2000);
  const j = await jet(''); console.log('bare jet at', JSON.stringify(j));
  await s.note('WEAPONS: a BARE Hornet 312 is on deck. Find it. In 30 s it gets two Sidewinders and a centre tank.', 30); await nap(30000);
  await gone('SHOW-arm'); await nap(2000);
  const k = await jet(`[1]=${AIM9},[5]={CLSID="{FPU_8A_FUEL_TANK}"},[9]=${AIM9}`); console.log('armed jet at', JSON.stringify(k));
  await s.note('ARMED now: Sidewinders on the wing tips and a tank under the middle? Same place? How did the swap look?', 40); await nap(40000);
  // tow bar moved by two men
  const a = [12, 4], b = [30, 4];
  const bar = await rig(s, 'tbar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, a, { base: 'Soldier M4' });
  const pool = (await s.men()).filter(m => /^(yellow|brown)/.test(m.name)).sort((x, y) => Math.hypot(x.f - a[0], x.r - a[1]) - Math.hypot(y.f - a[0], y.r - a[1])).slice(0, 2);
  console.log('men', pool.map(m => m.name).join(' '));
  const LAYOUTS = [['ONE EACH SIDE of the bar', [[0.8, -0.8], [0.8, 0.8]]], ['ONE AT EACH END of the bar', [[2.9, 0.35], [-2.9, -0.35]]]];
  for (const [words, offs] of LAYOUTS) {
    const at = (p, [df, dr]) => [p[0] + df, p[1] + dr];
    await s.note(`TOW BAR, ${words}: two shirts walk to it`, 20);
    for (const [i, m] of pool.entries()) await s.walk(m.k, at(a, offs[i]), 0);
    for (let n = 0; n < 120; n++) { const all = await s.men(); if (pool.every((m, i) => Math.hypot(all[m.k].f - at(a, offs[i])[0], all[m.k].r - at(a, offs[i])[1]) < 0.4)) break; await nap(500); }
    await nap(3000);
    await s.note('ROLLING: do they look like they move it? Do men and bar keep pace?', 20);
    await Promise.all([...pool.map((m, i) => s.walk(m.k, at(b, offs[i]), 0)), s.drive('tbar', bar, [a, b], { speed: 1.6 })]);
    await nap(17000);
    // back to the start without the men
    for (const [i, m] of pool.entries()) await s.walk(m.k, at(a, [offs[i][0], offs[i][1] < 0 ? -3 : 3]), 180);
    await s.drive('tbar', bar, [b, a], { speed: 3 }); await nap(14000);
  }
} finally {
  await s.hook('S.movers.tbar=nil return "ok"');
  await gone('SHOW-tbar-load'); await gone('SHOW-tbar'); await gone('SHOW-arm'); await s.note('Hornet 312 and tow bar removed', 8);
}
process.exit(0);
