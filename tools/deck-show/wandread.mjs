// Who has lit wands, and what lights them (native/wands/FINDINGS.md). NEVER RUN YET. Needs showwands.dll on the server: sh push.sh put native/wands/showwands.dll "Scripts/SourceGround"
// node wandread.mjs look                 reads only: every man and his wands on the server's copy (L lit, u unlit, - hidden, * lamp on), plus the full record of one director and one yellow shirt
// node wandread.mjs watch 300            reads only, every 2 s, prints changes: run it beside `node launch-cat2.mjs`
// node wandread.mjs give 2 [UNIT]        catapult 2 gets that parked jet (default 310) for 60 s, as dirlit.mjs, and prints what its men do; then the jet is taken back
// node wandread.mjs held 2               the same with an AI Hornet made for it whose engines run but which is never told to taxi; then it is removed
// node wandread.mjs write MAN ENTRY VALUE float|int --yes-write-memory    changes one value of that man's network record for 20 s, then puts the old one back
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const [what = 'look', ...arg] = process.argv.slice(2), HELD = 'SHOW-wand';
if (!['look', 'watch', 'give', 'held', 'write'].includes(what)) throw new Error('look, watch, give, held or write');
const cat = Number(arg[0]);
if ((what === 'give' || what === 'held') && ![1, 2, 3, 4].includes(cat)) throw new Error('catapult 1 to 4');
if (what === 'write' && (arg[4] !== '--yes-write-memory' || !['float', 'int'].includes(arg[3]) || arg.slice(0, 3).some(x => x === '' || !Number.isFinite(Number(x))))) throw new Error('write MAN ENTRY VALUE float|int --yes-write-memory');
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' }), ship = s.ids.obj;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
if (String(await s.hook('S.fw=S.fw or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showwands.dll]],"luaopen_trial")() return tostring(S.fw and S.fw.lit ~= nil)')) !== 'true') throw new Error('showwands.dll is not there');
const dll = call => s.hook(`return S.fw.${call}`);

let stop = false; process.on('SIGINT', () => { stop = true; }); process.on('SIGTERM', () => { stop = true; }); // the clean-up still runs
const wait = async ms => { for (const end = Date.now() + ms; Date.now() < end;) { if (stop) throw new Error('told to stop'); await nap(500); } };

let before = new Map();
/** Every man whose wands or place changed since the last look. */
async function look(all = false) {
  const text = String(await dll(`lit(${ship})`)), men = await s.men(), now = new Map(), lines = [];
  if (!text.startsWith('| ')) throw new Error(`no answer: ${text}`);
  for (const part of text.split('| ').slice(1)) {
    const [k, name, wands = ''] = part.trim().split(' '), m = men[k];
    if (m?.name !== name) continue; // the list changed between the two questions
    const old = before.get(k), at = [m.f, m.r];
    now.set(k, { wands, at: old && Math.hypot(at[0] - old.at[0], at[1] - old.at[1]) < 1 ? old.at : at });
    if (all || (old && (old.wands !== wands || now.get(k).at !== old.at))) lines.push(`${k} ${name} ${at.map(x => x.toFixed(0))} ${wands}`);
  }
  before = now;
  if (lines.length) say(lines.join(' | '));
  return men;
}
async function watch(seconds) { const end = Date.now() + seconds * 1000; while (Date.now() < end) { await look(); await wait(2000); } }

/** An AI Hornet on a free spot, engines started; it waits for a taxi clearance that is never given. */
async function makeHeld() {
  await s.mission(`local id=u:getID() local function wp(f,alt,v,kind,action,at) local x,z=P(f,0) return {x=x,y=z,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=kind~=nil,linkUnit=at,helipadId=at,task={id="ComboTask",params={tasks={}}}} end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="${HELD}",task="Nothing",uncontrolled=true,start_time=0,x=p.p.x,y=p.p.z,route={points={wp(0,18,70,"TakeOffParking","From Parking Area",id),wp(30000,1500,150)}},units={{name="${HELD}-1",type="FA-18C_hornet",skill="High",x=p.p.x,y=p.p.z,alt=18,alt_type="BARO",speed=0,heading=yaw,onboard_num="312",payload={pylons={},fuel=2500,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
  await nap(6000);
  await s.mission(`local g=Group.getByName("${HELD}") if g then g:getController():setCommand({id="Start",params={}}) end return net.lua2json({})`);
  await s.note('AI HORNET 312 starts its engines and stays parked. Nothing to watch for 100 s.', 30);
  await wait(100000);
}
const unmake = () => s.mission(`local g=Group.getByName("${HELD}") if g then g:destroy() end return net.lua2json({})`);

async function give(unit) {
  const jet = await s.mission(`local w=Unit.getByName("${unit}") if not w then return net.lua2json({}) end local f,r=F(w:getPoint()) return net.lua2json({id=w.id_,type=w:getTypeName(),f=f,r=r,player=w:getPlayerName()})`);
  if (!jet.id) throw new Error(`no ${unit}`);
  if (jet.player) throw new Error('that is a player\'s jet');
  say('jet', JSON.stringify(jet), '| crew', await dll(`crewis(${ship},${cat})`));
  await look(true);
  await s.note(`CATAPULT ${cat} gets ${jet.type} now. Its DIRECTOR: 1. does he give signs? 2. are his wands lit?`, 60);
  try {
    say(await s.hook(`return S.d.assign(${ship},${cat},${jet.id},1)`), '|', await s.hook(`return S.d.crew(${ship},${cat},1)`), '|', await dll(`crewis(${ship},${cat})`));
    await watch(60);
    say('at the end', await dll(`crewis(${ship},${cat})`)); await look(true);
  } finally { say(await s.hook(`return S.d.assign(${ship},${cat},0,1)`)); await s.note('The jet is taken back. Is he still lit?', 15); }
  await watch(15);
}

if (what === 'look') {
  const men = await look(true);
  for (const name of ['director', 'yellow']) { const m = men.find(x => x.name.startsWith(name)); if (m) say(m.k, m.name, await dll(`wands(${ship},${m.k})`)); }
  for (const m of men) say(m.k, m.name, 'state', await s.hook(`return S.d.gesture(${ship},${m.k},0,0)`), String(await dll(`wands(${ship},${m.k})`)).replace(/^.*net map/, 'map'));
  for (let c = 1; c <= 4; c++) say('catapult', c, await dll(`crewis(${ship},${c})`));
} else if (what === 'watch') { await look(true); await watch(Number(arg[0]) || 300); }
else if (what === 'give') await give(arg[1] ?? 'CRCDECK-CVN72-310');
else if (what === 'held') { try { await makeHeld(); await give(`${HELD}-1`); } finally { await unmake(); } }
else {
  const [man, entry, value, kind] = arg;
  say('before', await dll(`wands(${ship},${man})`));
  const was = /^was #([0-9a-f]{8})$/.exec(String(await dll(`wandnet(${ship},${man},${entry},${value},${kind === 'float' ? 1 : 0})`)));
  if (!was) throw new Error('nothing was written');
  try { await s.note('One man was changed. Does anyone hold LIT wands now?', 20); await wait(20000); say('while', await dll(`wands(${ship},${man})`)); }
  finally { say('put back', await dll(`wandback(${ship},${man},${entry},${parseInt(was[1], 16)})`)); }
}
process.exit(0);
