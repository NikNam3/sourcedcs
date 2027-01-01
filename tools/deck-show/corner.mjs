// node corner.mjs [radius] [degrees]: the test jet is towed forward round a corner to port and pushed back again. Tug, bar and jet each point their own way.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const steers = process.argv[2] ?? 'mount', [radius = 11, turn = 90] = process.argv.slice(3).map(Number);
// the tug goes about its other axle, the one that does not steer: metres from its middle, away from the jet (measured with tyres: 0.77 at the mount end, 0.90 at the far end)
// 'turned': the Navy's way, the tug backed onto the bar by its rear mount (2.85 m from its middle), its fixed rear wheels near the jet
const FIXED = steers === 'mount' ? 0.9 : steers === 'turned' ? -0.9 : -0.77, REACH = steers === 'turned' ? 2.85 : MOUNT, FACE = steers === 'turned' ? 0 : Math.PI;
// measured with tyres on the deck (2027-01-01), metres: nose wheel ahead of the jet's middle; bar's middle from its jet end and from its tug end; tug's middle from its mount
// nose wheel and wheelbase: DCS's own nose_gear_pos and main_gear_pos of the type (F-14B: 6.305, -0.849)
const tomcat = process.env.JET_TYPE === 'F-14B';
const NOSE = tomcat ? 6.305 : 2.985, BAR_JET = 2.49, BAR_TUG = 1.62, MOUNT = 1.63, WHEELBASE = tomcat ? 7.154 : 5.42;
const u = a => [Math.cos(a), Math.sin(a)], add = (p, d, a) => [p[0] + d * Math.cos(a), p[1] + d * Math.sin(a)];
const toward = (from, to) => Math.atan2(to[1] - from[1], to[0] - from[0]);
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const j = await s.jet(), h0 = (j.h * Math.PI) / 180;

// the tug leads; the bar's jet end is pulled after the mount, and the main wheels after the nose wheel
let nose = add([j.f, j.r], NOSE, h0), main = add(nose, -WHEELBASE, h0), tug = add(nose, BAR_JET + BAR_TUG + REACH + FIXED, h0), dir = h0, done = 0;
const arc = (radius * turn * Math.PI) / 180, DS = 0.05, samples = [];
for (;;) {
  const mount = add(tug, -(REACH + FIXED), dir), bar = toward(nose, mount);
  nose = add(mount, -(BAR_JET + BAR_TUG), bar);
  const jet = toward(main, nose);
  main = add(nose, -WHEELBASE, jet);
  if (samples.length === 0 || Math.hypot(...add(nose, -NOSE, jet).map((v, i) => v - samples.at(-1).jet[i])) >= 0.1 || done >= 2 + arc + 6)
    samples.push({ jet: add(nose, -NOSE, jet), h: jet, bar: [...add(nose, BAR_JET, bar), bar + Math.PI], tug: [...add(tug, -FIXED, dir), dir + FACE] });
  if (done >= 2 + arc + 6) break;
  if (done >= 2 && done < 2 + arc) dir -= DS / radius; // to port
  tug = add(tug, DS, dir); done += DS;
}
const deg = a => (a * 180) / Math.PI;
const out = samples.map(p => [p.jet[0], p.jet[1], deg(p.h)].map(v => Number(v.toFixed(3))));
const most = key => Math.max(...samples.map(p => Math.abs(deg(Math.atan2(Math.sin(p[key][2] - (key === 'tug' ? FACE : Math.PI) - p.h), Math.cos(p[key][2] - (key === 'tug' ? FACE : Math.PI) - p.h))))));
console.log(`${samples.length} places; bar up to ${most('bar').toFixed(0)}, tug up to ${most('tug').toFixed(0)} degrees off the jet's nose; ends at f ${samples.at(-1).tug[0].toFixed(0)} r ${samples.at(-1).tug[1].toFixed(0)}`);

for (const [name, key] of [['bar', 'bar'], ['tractor', 'tug']]) {
  const got = await s.mission(`local w=Unit.getByName("SHOW-${name}-1") local o=StaticObject.getByName("SHOW-${name}-load") if not (w and o) then return net.lua2json({}) end return net.lua2json({id=w.id_, ride=o:getPoint().y-w:getPoint().y})`);
  if (!got.id) throw new Error(`no ${name} standing`);
  const lua = samples.map(p => `{${[p.jet[0], p.jet[1], ...p[key]].map(v => v.toFixed(3))}}`);
  await s.hook(`S.follow("${name}",{id=${got.id},jet=${j.id},lower=${got.ride.toFixed(2)},samples={${lua}}}) return "following"`);
}
await s.mission('for _,o in ipairs(coalition.getStaticObjects(2)) do if o:getName():find("^SHOW%-axle") or o:getName()=="SHOW-mount" then o:destroy() end end return net.lua2json({})');
await s.note(`Corner: the tug steers with the wheels at the ${steers === 'turned' ? 'FRONT, turned around, backed onto the bar' : steers === 'mount' ? 'MOUNT end (run 1)' : 'FAR end (run 2)'}`, 30);
await nap(5000);
console.log(await s.roll(j, [out, [...out].reverse()]));
await nap(70000);
console.log(await s.hook('return "err "..tostring(S.err)'));
process.exit(0);
