import { connect } from './dcs.mjs';
const d = connect();
const at = () => d.hook('local m=SDCS_SHOW.movers.fork return m.at[1].." "..m.at[2]');
let last = await at();
for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 4000)); const now = await at(); if (now === last) break; last = now; }
console.log('stands at', last);
process.exit(0);
