// node gesture.mjs <member number> <gesture> : one message (recorded note 3225, patched) gives a deck man that gesture with lit wands on the players' screens; 0 = off.
import { execFileSync } from 'node:child_process';
import { connect } from './dcs.mjs';
const [who, what] = process.argv.slice(2).map(Number);
if (![who, what].every(x => Number.isInteger(x) && x >= 0 && x < 64)) throw new Error('gesture.mjs <member> <gesture>');
const b = Buffer.alloc(4); b.writeFloatBE(Number(await connect().hook('return DCS.getModelTime()')));
const hex = n => n.toString(16).padStart(2, '0');
console.log(execFileSync('node', ['wandrec.mjs', 'again', 'taxi.jsonl', `3225:5=${hex(who)},6=${b.toString('hex')},10=${hex(what)}`, '--yes-send'], { encoding: 'utf8', timeout: 90000 }).slice(0, 90));
process.exit(0);
