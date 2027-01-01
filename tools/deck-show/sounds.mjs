// read only: every function with "sound" or "radio" in its name that a mission can call
import { connect } from './dcs.mjs';
const d = connect();
import { openStage } from './stage.mjs';
const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.trigger(`local o={} for k,v in pairs(_G) do local n=tostring(k):lower() if type(v)=="function" and (n:find("sound") or n:find("radio") or n:find("loudspeak") or n:find("speaker")) then o[#o+1]=tostring(k) end end table.sort(o) return table.concat(o,", ")`));
process.exit(0);
