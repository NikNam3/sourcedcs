// What DCS sends when a man's wands light, and the same message for a man of our choice (native/wands/FINDINGS.md, section 9). NEVER RUN. Needs native/wands/showwands2.dll in Scripts/SourceGround.
// node wandsend.mjs look              reads only: every man's wands and last event, and how often each crew message was handled
// node wandsend.mjs watch 300         reads only, twice a second, prints what changes: run it beside `node launch-cat2.mjs`
// node wandsend.mjs send NAME EVENT --yes-send [CREW]    one "crew event" for that man (yellow-01, 6) to every player. The server's own copy is not touched
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const [what = 'look', ...arg] = process.argv.slice(2);
if (!['look', 'watch', 'send'].includes(what)) throw new Error('look, watch or send');
const event = Number(arg[1]);
if (what === 'send' && (arg[2] !== '--yes-send' || !Number.isInteger(event) || event < 0 || event > 49)) throw new Error('send NAME EVENT --yes-send [CREW]');
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' }), ship = s.ids.obj;
const say = (...a) => console.log(new Date().toISOString().slice(11, 22), ...a);
if (String(await s.hook('S.fw2=S.fw2 or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showwands2.dll]],"luaopen_trial")() return tostring(S.fw2 and S.fw2.event ~= nil)')) !== 'true') throw new Error('showwands2.dll is not there');
const dll = async call => String(await s.hook(`return S.fw2.${call}`));
const names = (await s.men()).map(m => m.name);

async function read() {
  const [head, ...rest] = (await dll(`states(${ship})`)).split('| '), mails = (await dll('mails()')).split('| ').slice(1);
  if (!rest.length || !mails.length) throw new Error(`no answer: ${head}`);
  const men = rest.map(line => { const [k, id, , ev, ev2, , fresh, , t, wands = ''] = line.trim().split(' '); return { k: Number(k), id: Number(id), text: `event ${ev} ${ev2} changed ${fresh} t ${t} ${wands}` }; });
  return { crew: Number(/taxi crew (-?\d+)/.exec(head)?.[1]), head: head.trim(), men, mails: new Map(mails.map(l => { const [id, ...t] = l.trim().split(' '); return [id, t.join(' ')]; })) };
}
const first = await read();
say(first.head);
if (what === 'look') { for (const m of first.men) say(m.k, names[m.k], 'number', m.id, m.text); for (const [id, t] of first.mails) say('message', id, t); }
else if (what === 'watch') {
  let old = first;
  for (const end = Date.now() + (Number(arg[0]) || 300) * 1000; Date.now() < end; await nap(500)) {
    const now = await read();
    now.men.forEach((m, i) => { if (m.text !== old.men[i]?.text) say(names[m.k], 'number', m.id, m.text); });
    for (const [id, t] of now.mails) if (t !== old.mails.get(id)) say('   message', id, t, 'was', old.mails.get(id)?.split(' ').slice(1).join(' '));
    old = now;
  }
} else {
  const m = first.men.find(x => names[x.k] === arg[0]), crew = arg[3] === undefined ? first.crew : Number(arg[3]);
  if (!m || !/^(yellow|brown)/.test(arg[0])) throw new Error(`${arg[0]} is not one of the taxi crew`);
  if (!Number.isInteger(crew) || crew < 0) throw new Error('the taxi crew has no number: give it at the end');
  await s.note(`${arg[0]}: are his wands LIT from now on?`, 20);
  say(await dll(`event(${ship},${crew},${m.id},${event},1)`)); await nap(5000);
  const after = await read(); say('server\'s copy', after.men.find(x => x.k === m.k)?.text);
}
process.exit(0);
