// node heights.mjs: read only. How high the ship is over the deck at places about the island.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
console.log(await s.mission(`local o={has=tostring(land.getSurfaceHeightWithObjects),hip=tostring(land.getIP)} local x,z=P(-48,26) if land.getSurfaceHeightWithObjects then o.nest=tostring(land.getSurfaceHeightWithObjects({x=x,y=z})) end local ip=land.getIP({x=x,y=p.p.y+150,z=z},{x=0,y=-1,z=0},200) o.ip=ip and ip.y or "none" o.deck=p.p.y+20.15 return net.lua2json(o)`));
process.exit(0);
