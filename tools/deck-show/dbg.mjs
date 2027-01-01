import { connect } from './dcs.mjs';
const d = connect();
const q = s => JSON.stringify(s);
console.log(await d.hook(`local a=net.dostring_in('mission', ${q(`a_do_script(${q('local o=StaticObject.getByName("SHOW-lifted-load") trigger.action.setUserFlag("SHOW_ID", o and o.id_ or 7)')})`)}) local b,c=net.dostring_in('mission','return tostring(trigger.misc.getUserFlag("SHOW_ID"))') return tostring(a).." | "..tostring(b).." | "..tostring(c)`));
console.log(await d.mission('local o=StaticObject.getByName("SHOW-lifted-load") return net.lua2json({id=o and o.id_})'));
process.exit(0);
