// node hop.mjs: the tow bar "rolls" by being made anew, tied to the ship, a little further on each time; the old one goes once the new one is there.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const from = s.spot();
await s.note('Tow bar behind you to port: it will roll 12 m forward and back, first coarse, then fine', 20);
let n = 0, old = null;
const put = async f => {
  const name = `SHOW-hop-${n++}`;
  await s.mission(`coalition.addStaticObject(u:getCountry(),{name="${name}",type="ERO_MD1_TowBar",category="Fortifications",heading=0,x=p.p.x,y=p.p.z,linkUnit=u:getID(),linkOffset=true,offsets={x=${f},y=${from[1]},angle=0}})
${old ? `local o=StaticObject.getByName("${old}") if o then o:destroy() end` : ''} return net.lua2json({})`);
  old = name;
};
await put(from[0]);
await nap(6000);
for (const [label, step, wait] of [['1: five steps a second', 0.3, 200], ['2: as fast as it goes', 0.1, 0]]) {
  await s.note(`TOW BAR ${label}`, 8);
  const t = Date.now(), first = n;
  for (const dir of [1, -1]) for (let d = 0; d <= 12; d += step) { await put(from[0] + (dir > 0 ? d : 12 - d)); if (wait) await nap(wait); }
  console.log(label, `${((n - first) / ((Date.now() - t) / 1000)).toFixed(1)} a second`);
  await nap(4000);
}
process.exit(0);
