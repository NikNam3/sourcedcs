// node sink.mjs: sinks the island-created truck by exactly what its load rides above it, so the load stands on the deck.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const got = await s.mission('local w=Unit.getByName("SHOW-island-1") local o=StaticObject.getByName("SHOW-island-load") return net.lua2json({id=w.id_, ride=o:getPoint().y-w:getPoint().y})');
await s.drive('island', { id: got.id }, [[-38, -7], [-36, -7], [-38, -7]], { speed: 1, lower: Number(got.ride.toFixed(2)) });
await s.note(`Starboard tug: truck now sunk ${got.ride.toFixed(2)} m, moves 2 m and back`, 40);
await nap(8000);
const at = await s.mission('local w=Unit.getByName("SHOW-island-1") local o=StaticObject.getByName("SHOW-island-load") return string.format("load at %.2f (deck 20.15), truck at %.2f", o:getPoint().y, w:getPoint().y)');
console.log(got.ride.toFixed(2), '|', at);
process.exit(0);
