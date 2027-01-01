// node ready.mjs: waits for a level ship, then reads back what the steps need.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const d = connect();
for (let i = 0; ; i++) {
  try {
    const s = await openStage(d, { at: [-48, 6], jet: 'CRCDECK-CVN72-310' });
    console.log(s.loaded, JSON.stringify(s.ids));
    const men = await s.men();
    console.log('walkers', men.length);
    console.log('jet', JSON.stringify(await s.jet().catch(e => e.message)));
    console.log('DLL', await s.hook('return tostring(S.d.men~=nil).." "..tostring(S.d.sign~=nil).." "..tostring(S.d.pace~=nil).." extra "..tostring(S.x~=nil).." err "..tostring(S.err)'));
    console.log('players', JSON.stringify(await s.players()));
    process.exit(0);
  } catch (e) {
    if (i > 16) { console.log(e.message); process.exit(1); }
    console.log(e.message); await nap(20000);
  }
}
