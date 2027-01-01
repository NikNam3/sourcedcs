import { connect } from './dcs.mjs';
console.log(await connect().mission(`local o=StaticObject.getByName("SHOW-bar-load") if not o then return "no bar on deck now" end local b=o:getDesc().box return string.format("%s length x %.2f..%.2f width z %.2f..%.2f",o:getTypeName(),b.min.x,b.max.x,b.min.z,b.max.z)`));
process.exit(0);
