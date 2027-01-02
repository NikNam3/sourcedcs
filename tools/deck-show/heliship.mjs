// J08: an SH-60B made ON the ship with engines running, flown out and landed on her by DCS alone, with crc-sync's own tanker/helicopter order (spawnLua, read only from the deck-crew tree). No memory writes.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import flown from '/home/nklx/dev/personal/sourcedcs-crew/crc-sync/src/flight-runtime/ships/flown/dcs-flown-lua.js';
const d = connect(), s = await openStage(d, { at: [0, -2] });
const parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const HER = 'local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end ';
const gone = () => d.mission('local g=Group.getByName("SHOW-h") if g then g:destroy() end return net.lua2json({})');
const ship = parse(await d.mission(HER + 'return net.lua2json({name=u:getName()})')).name;
await gone(); await nap(2000);
const lua = flown.spawnLua({ what: 'show', name: 'SHOW-h', ship, type: 'SH-60B', side: '600', callsign: 'FORD11', mhz: 127.5,
  how: { category: 'HELICOPTER', task: 'Transport', isHot: true, legs: [[Math.PI * 0.5, 900], [Math.PI * 0.85, 1500]], altM: 80, ms: 35 } });
if (!lua.includes('wp(p.x,p.z,0,70,nil,"Land"')) throw new Error('the order changed');
console.log(parse(await d.mission(lua.replace('wp(p.x,p.z,0,70,nil,"Land"', 'wp(p.x,p.z,0,25,nil,"Land"'))));
await s.note('HELICOPTER started on the deck (forward, port side probably). It should take off, go right and astern, and come back to land by itself.', 40);
let far = false, downFor = 0;
for (let i = 0; i < 54; i++) {
  await nap(10000);
  const h = parse(await d.mission(HER + 'local w=Unit.getByName("SHOW-h-1") if not w then return net.lua2json({gone=true}) end local p=u:getPosition() local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z),y=math.floor(a.y*10)/10,air=w:inAir()})'));
  console.log(i * 10 + 10, 's', h.gone ? 'gone' : `f ${h.f} r ${h.r} y ${h.y} ${h.air ? 'AIR' : 'DOWN'}`);
  if (h.gone) break;
  if (Math.hypot(h.f, h.r) > 500) far = true;
  downFor = far && !h.air ? downFor + 1 : 0;
  if (downFor >= 4) { console.log('landed and stayed'); break; }
}
await gone();
process.exit(0);
