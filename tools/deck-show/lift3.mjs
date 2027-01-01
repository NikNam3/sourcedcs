// node lift3.mjs [r]: a tug created at the island (r metres right of the middle line) and driven out to stand beside a normally created one.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const r = Number(process.argv[2] ?? 26);
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const measure = name => s.mission(`local w=Unit.getByName("SHOW-${name}-1") local o=StaticObject.getByName("SHOW-${name}-load") if not (w and o) then return "gone" end
local p=u:getPosition() local a=o:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return string.format("f %.1f r %.1f load at %.2f, %.2f above its truck", dx*p.x.x+dz*p.x.z, dx*p.z.x+dz*p.z.z, a.y, a.y-w:getPoint().y)`);
const rig = async (name, from, to) => {
  const t = await s.vehicle(name, 'P20_drivable', from);
  await nap(3000);
  await s.rider(`${name}-load`, t, { type: 'AS32-31A', category: 'ADEquipment' });
  await nap(3000);
  console.log(name.padEnd(7), 'created  ', await measure(name));
  await s.drive(name, t, [from, [from[0], to[1]], to], { speed: 2 });
};
await rig('plain', [-48, -14], [-38, -14]);
await rig('island', [-48, r], [-38, -7]);
await s.note('Port tug: created on clear deck. Starboard tug: created at the island, driving out', 60);
await nap(22000);
for (const n of ['plain', 'island']) console.log(n.padEnd(7), 'arrived  ', await measure(n));
process.exit(0);
