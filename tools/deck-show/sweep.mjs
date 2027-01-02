// node sweep.mjs <from> <to>: yellow-12 (member 10) gets each gesture for 6 s from a reset, its number on the screen.
import { execFileSync } from 'node:child_process';
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const [from, to] = process.argv.slice(2).map(Number), d = connect();
const send = n => execFileSync('node', ['gesture.mjs', '10', String(n)], { timeout: 90000 });
const show = t => d.mission(`trigger.action.outText(${JSON.stringify(t)},6,true) return net.lua2json({})`);
for (let n = from; n <= to; n++) { send(0); await nap(1000); await show(`GESTURE ${n}`); send(n); await nap(6000); console.log('sent', n); }
send(0); await show('end');
process.exit(0);
