// node armflow.mjs [off]: job L with pallets: toStore, lift, bring, meet, setDown, load, isMore, home. A forklift, two deck men as loaders, a cold AI Hornet, two pallets at a bomb farm. DRY=1 only prints the routes.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect(), FRONT = 0.97, BACK = 0.53, GAP = 2.0, SPEED = 1.5, RAD = Math.PI / 180;
const HER = 'local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() ';
const parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const dropJet = () => d.mission('local g=Group.getByName("SHOW-arm") if g then g:destroy() end return net.lua2json({})');
const dropRig = async n => { await d.hook(`if SDCS_SHOW and SDCS_SHOW.movers then SDCS_SHOW.movers["${n}"]=nil end return "ok"`); await d.mission(`local o=StaticObject.getByName("SHOW-${n}-load") if o then o:destroy() end local g=Group.getByName("SHOW-${n}") if g then g:destroy() end return net.lua2json({})`); };
const off = async () => { for (const n of ['fk', 'b1', 'b2', 'fb']) await dropRig(n); await dropJet(); };
await off(); if (process.argv[2] === 'off') process.exit(0);
const MK82 = '{CLSID="{BCE4E030-38E9-423E-98ED-24BE3DA87C32}"}';
const jet = async pylons => {
  await dropJet(); await nap(600);
  await d.mission(HER + `local h=math.atan2(p.x.z,p.x.x) local id=u:getID()
local function wp(f,alt,v,kind,action,ship) return {x=p.p.x+p.x.x*f,y=p.p.z+p.x.z*f,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=kind~=nil,linkUnit=ship,helipadId=ship,task={id="ComboTask",params={tasks={}}}} end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="SHOW-arm",task="Nothing",uncontrolled=true,start_time=0,x=p.p.x,y=p.p.z,route={points={wp(0,18,70,"TakeOffParking","From Parking Area",id),wp(30000,1500,150)}},units={{name="SHOW-arm-1",type="FA-18C_hornet",skill="High",x=p.p.x,y=p.p.z,alt=18,alt_type="BARO",speed=0,heading=h,onboard_num="312",payload={pylons={${pylons}},fuel=2500,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
};
const s = await openStage(d, { at: [0, -2] });
await jet(''); await nap(6000);
const j = parse(await d.mission(HER + 'local w=Unit.getByName("SHOW-arm-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local q=w:getPosition() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({f=dx*p.x.x+dz*p.x.z,r=dx*p.z.x+dz*p.z.z,h=math.atan2(q.x.x*p.z.x+q.x.z*p.z.z,q.x.x*p.x.x+q.x.z*p.x.z)})'));
if (j.gone) throw new Error('no jet');
if (Math.abs(j.f + 129) > 6 || Math.abs(j.r - 26) > 5) throw new Error(`the jet is not on the spot the routes were laid for: ${j.f.toFixed(0)},${j.r.toFixed(0)}`);
const ch = Math.cos(j.h), sh = Math.sin(j.h), side = -1; // the left wing, which points inboard here
const at = (x, y) => [j.f + x * ch - side * y * sh, j.r + x * sh + side * y * ch]; // x ahead of the jet's middle, y out from it
const toJet = (j.h / RAD) + 90; // heading from the left side toward the jet, degrees
// poses are [f, r, heading] of the forklift's middle
const u = h => [Math.cos(h * RAD), Math.sin(h * RAD)];
const front = ([f, r, h]) => [f + FRONT * u(h)[0], r + FRONT * u(h)[1]];
const PAL = [[-100, 23], [-94, 23]], HOME = [-105, 19, 0], pick = i => [PAL[i][0], PAL[i][1] - GAP, 90];
const setAt = i => { const [f, r] = at(-0.5 - i * 1.3, 5.5); return [f - GAP * u(toJet)[0], r - GAP * u(toJet)[1], toJet]; };
const curve = (a, b, back) => { // front axle from pose a to pose b; backing, the travel is against the heading
  const p = front(a), q = front(b), k = Math.hypot(q[0] - p[0], q[1] - p[1]) / 3, sg = back ? -1 : 1;
  const c1 = [p[0] + sg * k * u(a[2])[0], p[1] + sg * k * u(a[2])[1]], c2 = [q[0] - sg * k * u(b[2])[0], q[1] - sg * k * u(b[2])[1]];
  return Array.from({ length: 31 }, (_, n) => { const t = n / 30, m = 1 - t; return [0, 1].map(x => m ** 3 * p[x] + 3 * m * m * t * c1[x] + 3 * m * t * t * c2[x] + t ** 3 * q[x]); });
};
const route = (poses, back) => poses.slice(1).flatMap((b, i) => curve(poses[i], b, back).slice(i ? 1 : 0));
const len = p => p.slice(1).reduce((a, q, k) => a + Math.hypot(q[0] - p[k][0], q[1] - p[k][1]), 0);
const legs = i => ({
  toStore: i === 0 ? [[[HOME, [-101, 13, 45], pick(0)], false]] : [[[[-122, 9, 0], [-110, 10, 0], [PAL[i][0] - 7, 14, 30], pick(i)], false]],
  back: [[[pick(i), [PAL[i][0] + 7, 14, 180]], true]],
  bring: [[[[PAL[i][0] + 7, 14, 180], [-118, 9, 180], [-130, 8, 180], [-139, 15, 90], setAt(i)], false]],
  leave: [[[setAt(i), [-142, 12, 0]], true], [[[-142, 12, 0], [-122, 9, 0]], false]],
  home: [[[[-122, 9, 0], [-112, 14, 30], HOME], false]],
});
if (process.env.DRY) { for (const i of [0, 1]) for (const [n, ls] of Object.entries(legs(i))) for (const [p, b] of ls) { const pts = route(p, b); console.log(i, n, len(pts).toFixed(0), 'm, f', Math.min(...pts.map(q => q[0])).toFixed(0), Math.max(...pts.map(q => q[0])).toFixed(0), 'r', Math.min(...pts.map(q => q[1])).toFixed(0), Math.max(...pts.map(q => q[1])).toFixed(0)); } await off(); process.exit(0); }
const boxes = [];
for (const i of [0, 1]) boxes.push(await rig(s, `b${i + 1}`, { type: 'ammo_cargo', shape: null, category: 'Cargos' }, PAL[i]));
const fork = await rig(s, 'fk', { type: 'CV_59_H60', category: 'ADEquipment' }, [HOME[0], HOME[1]]);
const hold = (name, v, pts, extra) => d.hook(`SDCS_SHOW.drive("${name}",{id=${v.id},path={${pts.map(([f, r]) => `{${f.toFixed(3)},${r.toFixed(3)}}`)}},${extra}}) return "ok"`);
const AX = `axles={${FRONT},${BACK}},rearSteer=true`;
for (const i of [0, 1]) await hold(`b${i + 1}`, boxes[i], [PAL[i], PAL[i]], `speed=0,lower=${boxes[i].lower},face=0`);
await hold('fk', fork, [front(HOME), front([HOME[0] + 0.01, HOME[1], HOME[2]])], `speed=0,lower=${fork.lower},${AX}`);
const drive = async (ls, carry) => {
  for (const [poses, back] of ls) {
    const p = route(poses, back), time = len(p) / SPEED;
    if (carry) { const pts = p.map((q, k) => { const a = p[Math.max(0, k - 1)], b = p[Math.min(p.length - 1, k + 1)], h = Math.atan2(b[1] - a[1], b[0] - a[0]) + (back ? Math.PI : 0); return [q[0] + (GAP - FRONT) * Math.cos(h), q[1] + (GAP - FRONT) * Math.sin(h)]; });
      await hold(carry.name, carry.box, pts, `speed=${len(pts) / time},lower=${carry.height},face=0`); }
    await hold('fk', fork, p, `speed=${SPEED},lower=${fork.lower},back=${back},${AX}`);
    await nap(time * 1000 + 700);
  }
};
const lift = async (c, up) => { for (let n = 1; n <= 10; n++) { c.height = c.box.lower - 0.25 * (up ? n : 10 - n) / 10; await d.hook(`SDCS_SHOW.movers["${c.name}"].lower=${c.height} return "ok"`); await nap(250); } await nap(2000); };
const say = (step, text) => { console.log(step); return s.note(`ARMING, ${step}: ${text}`, 12); };
// the two loaders: the nearest green, white or brown shirts to the jet
const man = async name => (await s.men()).find(m => m.name === name);
const loaders = (await s.men()).filter(m => /^(green|white|brown)/.test(m.name)).sort((a, b) => Math.hypot(a.f - j.f, a.r - j.r) - Math.hypot(b.f - j.f, b.r - j.r)).slice(0, 2).map(m => m.name);
console.log('loaders', loaders.join(' '));
const walkTo = async (places, deg) => {
  await Promise.all(places.map(async ([f, r], i) => { const m = await man(loaders[i]); await s.walk(m.k, [f, r], deg); }));
  for (let n = 0; n < 240; n++) { const now = await Promise.all(loaders.map(man)); if (now.every((m, i) => Math.hypot(m.f - places[i][0], m.r - places[i][1]) < 0.6)) break; await nap(400); }
};
const waitAt = [at(1.5, 9), at(-2.5, 9)];
await s.note('ARMING DEMO aft on the starboard side: Hornet 312, a forklift and two pallets at the bomb farm. Two loaders walk to the jet first. Starts in 15 seconds.', 14); await nap(15000);
const loaded = [], PYLON = [3, 2];
await walkTo(waitAt, toJet);
for (const i of [0, 1]) {
  const L = legs(i), c = { name: `b${i + 1}`, box: boxes[i], height: boxes[i].lower };
  await say('toStore', 'the forklift drives to a pallet at the bomb farm'); await drive(L.toStore);
  await say('lift', 'the pallet is picked up'); await lift(c, true);
  await say('bring', 'the forklift takes it beside the jet'); await drive(L.back, c); await drive(L.bring, c);
  await say('setDown', 'the pallet is set down'); await lift(c, false);
  await drive(L.leave);
  await say('load', 'both loaders load it (20 s here, 2 minutes for real)');
  await walkTo([at(0.4 - i * 1.3, 4.3), at(-1.4 - i * 1.3, 4.3)], toJet);
  for (const n of loaders) await s.sign((await man(n)).k, 6);
  await nap(20000);
  await dropRig(c.name); loaded.push(`[${PYLON[i]}]=${MK82}`); await jet(loaded.join(',')); console.log('loaded pylon', PYLON[i]); await nap(4000);
  await walkTo(waitAt, toJet);
}
await say('home', 'no more pallets: the forklift goes back'); await drive(legs(1).home);
await say('end', 'done. Two Mk 82 on the left wing?');
process.exit(0);
