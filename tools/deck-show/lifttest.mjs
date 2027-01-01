// node lifttest.mjs: a soldier stands mid-deck with a crate on him; the crate's height is then rewritten in the server's memory to 8 m, in the same moment it is made. Does the player see it high?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
await s.hook('S.f7=S.f7 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showlift.dll]],"luaopen_trial")() return tostring(S.f7 ~= nil)');
const run = lua => s.hook(`net.dostring_in('mission', ${JSON.stringify(`a_do_script(${JSON.stringify(lua)})`)}) return net.dostring_in('mission','return tostring(trigger.misc.getUserFlag("SHOW_ID"))')`);
for (const [name, f, up] of [['plain', 0, 0], ['lifted', 6, 8]]) {
  const v = await s.vehicle(name, 'Soldier M4', [f, -2], 0, 0);
  await nap(2500);
  const { id } = await s.mission(`local o=StaticObject.getByName("SHOW-${name}-load") if o then o:destroy() end local p=u:getPoint() coalition.addStaticObject(u:getCountry(),{name="SHOW-${name}-load",type="Cargo06",shape_name="M92_Cargo06",category="Fortifications",x=p.x,y=p.z,heading=0,linkUnit=${v.unit},linkOffset=true,offsets={x=0,y=0,angle=0}}) o=StaticObject.getByName("SHOW-${name}-load") return net.lua2json({id=o and o.id_})`);
  console.log(name, 'id', id, await s.hook(`return S.f7.lift(${id},${up})`));
  // in the same hook call for the lifted one would be sooner still; first see whether anything arrives at all
}
await s.note('Mid-deck: two soldiers, each with a crate. 6 m bowward one crate should be HIGH (8 m) if your DCS got it', 30);
process.exit(0);
