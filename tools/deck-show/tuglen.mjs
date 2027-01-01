import { connect } from './dcs.mjs';
console.log(await connect().mission(`local o=StaticObject.getByName("SHOW-tractor-load") if not o then return "no tug on deck now" end local b=o:getDesc().box return string.format("%s x %.2f..%.2f",o:getTypeName(),b.min.x,b.max.x)`));
process.exit(0);
