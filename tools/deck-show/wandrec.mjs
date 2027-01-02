// Records every crew message DCS sends, and sends chosen ones again, changed (native/wands/FINDINGS.md, section 10). Needs native/wands/showwands3.dll in Scripts/SourceGround. NEVER RUN.
// node wandrec.mjs look                                  reads only: the crew messages and their numbers
// node wandrec.mjs record FILE 300 --yes-record          notes what goes out for 300 s (run it beside `node taxi.mjs`), prints it with the men's changes, and takes the recorder out again
// node wandrec.mjs stop                                  takes the recorder out, if `record` died
// node wandrec.mjs again FILE 12 15:5=0a 16:4=01038001,8=02 --yes-send    sends notes 12, 15 and 16 again, 1.5 s apart; 5=0a puts the byte(s) 0a at place 5 (places 0 to 3 are the ship)
//   without --yes-send it only builds them on the server and reads them back
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const argv = process.argv.slice(2), yes = argv.includes('--yes-send'), [what, file, ...rest] = argv.filter(a => !a.startsWith('--'));
if (!['look', 'record', 'stop', 'again'].includes(what)) throw new Error('look, record, stop or again');
if (what === 'record' && (!argv.includes('--yes-record') || !file)) throw new Error('record FILE SECONDS --yes-record');
if (what === 'again' && !rest.length) throw new Error('again FILE NOTE ... [--yes-send]');
const say = (...a) => console.log(new Date().toISOString().slice(11, 22), ...a);
export const changed = (hex, sets) => (sets ? sets.split(',') : []).reduce((h, s) => {
  const [, at, put] = /^(\d+)=((?:[0-9a-f]{2})+)$/i.exec(s) ?? [], i = 2 * Number(at);
  if (!put || Number(at) < 4 || i + put.length > h.length) throw new Error(`bad change ${s}`);
  return h.slice(0, i) + put.toLowerCase() + h.slice(i + put.length);
}, hex);
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' }), ship = s.ids.obj;
if (String(await s.hook('S.fw3=S.fw3 or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showwands3.dll]],"luaopen_trial")() return tostring(S.fw3 and S.fw3.rec ~= nil)')) !== 'true') throw new Error('showwands3.dll is not there');
const dll = async call => String(await s.hook(`return S.fw3.${call}`));
const alone = async () => {
  const on = String(await s.hook('local r={} for _,i in ipairs(net.get_player_list() or {}) do r[#r+1]=net.get_player_info(i,"name") end return table.concat(r,"\\n")')).split('\n').filter(n => !/^(Server|TEST_PLAYER)$/.test(n.trim()));
  if (on.length) throw new Error(`others are on: ${on.length}`);
};
if (what === 'look' || what === 'stop') say((await dll(`rec(${what === 'stop' ? 0 : 2})`)).replaceAll('| ', '\n  '));
if (what === 'record') {
  const names = (await s.men()).map(m => m.name), kinds = new Map(), notes = []; let old = [], stop = false;
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop = true; });
  const men = async () => (await dll(`states(${ship})`)).split('| ').slice(1).map(l => { const [k, id, , ev, ev2, , , , t, wands = ''] = l.trim().split(' '); return { who: `${names[k]} number ${id}`, text: `event ${ev} ${ev2} t ${t} ${wands}` }; });
  await alone();
  try {
    const first = await dll('rec(1)'); say(first.split('|')[0]);
    if (!first.startsWith('recording 1')) throw new Error('not recording');
    for (const l of first.split('| ').slice(1)) { const [id, name] = l.trim().split(' '); kinds.set(id, name.replace(/^\?proc|@wAirbase.*/g, '')); }
    old = await men();
    for (const end = Date.now() + (Number(rest[0]) || 300) * 1000; !stop && Date.now() < end; await nap(500)) {
      for (const l of (await dll(`tape(${notes.length})`)).split('| ').slice(1)) {
        const [i, t, who, id, size, hex = ''] = l.trim().split(' '); notes.push({ i: Number(i), t: Number(t), who: Number(who), id, name: kinds.get(id), size: Number(size), hex });
        say(`  ${i} t ${t} to ${who} ${kinds.get(id)} (${id}) ${size}: ${hex.slice(0, 8)} ${hex.slice(8)}`);
      }
      writeFileSync(file, notes.map(n => JSON.stringify(n)).join('\n') + '\n');
      const now = await men(); now.forEach((m, i) => { if (m.text !== old[i]?.text) say(m.who, m.text); }); old = now;
    }
  } finally { say((await dll('rec(0)')).split('|')[0]); }
}
if (what === 'again') {
  const notes = readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const list = rest.map(r => { const [i, sets] = r.split(':'), n = notes.find(x => x.i === Number(i)); if (!n || n.size * 2 !== n.hex.length) throw new Error(`no whole note ${i}`); return { ...n, hex: changed(n.hex, sets) }; });
  if (yes) await alone();
  for (const n of list) { say(n.i, n.name, n.hex, '->', await dll(`again(${ship},${parseInt(n.id, 16)},"${n.hex}",${yes ? 1 : 0})`)); await nap(1500); }
}
process.exit(0);
