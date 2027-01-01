// node swing.mjs [degrees] [seconds a swing] [for seconds]: bar and tug on the test jet's nose wheel, swinging left and right about it; then they stand straight.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const [deg = 45, period = 16, ends = 240] = process.argv.slice(2).map(Number);
// measured with tyres on the deck (2027-01-01): nose wheel from the jet's middle; bar's middle from its jet end; bar's and tug's middle from the nose wheel
const NOSE = 2.985, D = { bar: 2.39, tractor: 2.39 + 1.62 + 1.63 };
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
await s.mission('for _,n in ipairs({"mark","end-aft","end-fwd","mount"}) do local o=StaticObject.getByName("SHOW-"..n) if o then o:destroy() end end return net.lua2json({})');
const j = await s.jet(), h = (j.h * Math.PI) / 180;
const pivot = [j.f + NOSE * Math.cos(h), j.r + NOSE * Math.sin(h)];
// from the trucks and loads that stand on the deck, so it also works after the mover has let them go
console.log(await s.hook('local e=S.err S.err=nil return "last error: "..tostring(e)'));
const got = {};
for (const n of Object.keys(D)) {
  got[n] = await s.mission(`local w=Unit.getByName("SHOW-${n}-1") local o=StaticObject.getByName("SHOW-${n}-load") if not (w and o) then return net.lua2json({}) end return net.lua2json({id=w.id_, ride=o:getPoint().y-w:getPoint().y})`);
  if (!got[n].id) throw new Error(`no ${n} standing`);
}
for (const [n, d] of Object.entries(D)) { const at = [pivot[0] + d * Math.cos(h), pivot[1] + d * Math.sin(h)]; await s.drive(n, { id: got[n].id, lower: Number(got[n].ride.toFixed(2)) }, [at, at], { speed: 0 }); }
await s.note(`Bar and tug on the nose wheel: swinging ${deg} degrees to each side`, 30);
await nap(3000);
for (const [n, d] of Object.entries(D)) await s.hook(`S.swing("${n}",{id=${got[n].id},lower=${Number(got[n].ride.toFixed(2))},pivot={${pivot}},axis=${h},d=${d},amp=${(deg * Math.PI) / 180},period=${period},ends=${ends}}) return "swinging"`);
console.log(got);
await nap(2000);
console.log(await s.hook('return "err "..tostring(S.err)'));
process.exit(0);
