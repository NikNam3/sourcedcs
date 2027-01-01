// node probe-water.mjs: a soldier made in the sea beside the ship (and under her), a load put on him: where does each end up?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
const drop = () => s.mission('local o=StaticObject.getByName("SHOW-probe-load") if o then o:destroy() end local g=Group.getByName("SHOW-probe") if g then g:destroy() end return net.lua2json({})');
await s.hook('S.movers.probe=nil return "dropped"'); await drop();
for (const [word, f, r, off, extra] of [['deck x/y, offset -45', -20, 60, -45, true], ['deck x/y, no offsets', -20, 60, 0, true], ['deck x/y, offset +45', -20, 60, 45, true]]) {
  const v = await s.vehicle('probe', 'Soldier M4', [f, r]);
  await nap(1500);
  await s.hook('S.movers.probe=nil return "left alone"'); await nap(1000);
  const made = await s.mission(`local tx,tz=P(-20,15) local ok,e=pcall(coalition.addStaticObject,u:getCountry(),{name="SHOW-probe-load",type="Cargo06",shape_name="M92_Cargo06",category="Fortifications",x=tx,y=tz,heading=0,linkUnit=${v.unit},${off ? `linkOffset=true,offsets={x=0,y=${off},angle=0}` : 'linkOffset=false'}}) return net.lua2json({ok=ok,err=tostring(e)})`);
  const y = await s.mission('local w=Unit.getByName("SHOW-probe-1") local o=StaticObject.getByName("SHOW-probe-load") if not (w and o) then return net.lua2json({gone=true}) end local a,b=w:getPoint(),o:getPoint() local bf,br=F(b) local af,ar=F(a) return net.lua2json({man=a.y, load=b.y, manAt=math.floor(af)..","..math.floor(ar), loadAt=math.floor(bf)..","..math.floor(br)})');
  console.log(word, 'offset', off, JSON.stringify(y), made.ok === false ? made.err : '');
  await drop(); await nap(1000);
}
process.exit(0);
