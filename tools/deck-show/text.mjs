// shows the taxi text to whoever sits in a jet, for 30 seconds
import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.mission(`local o={} for side=0,2 do for _,w in ipairs(coalition.getPlayers(side)) do trigger.action.outTextForUnit(w:getID(),"TAXI to catapult 2",30,false) o[#o+1]=w:getName() end end return net.lua2json(o)`));
process.exit(0);
