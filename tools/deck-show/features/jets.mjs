// Aircraft on deck and in the hangar.
import { nap, q } from '../stage.mjs';

const manual = text => async () => { console.log(`\n  ${text}\n`); };
const move = async (s, legs, opts, ms = 45000) => { const j = await s.jet(); console.log(await s.roll(j, legs(j), opts)); await nap(ms); };
const ahead = (j, m, deg = 0) => { const h = (j.h * Math.PI) / 180; return [j.f + m * Math.cos(h), j.r + m * Math.sin(h), j.h + deg]; };
/** Straight on, then a quarter circle to the right of 8 m: the places, each with its heading. */
const curve = j => { const h = (j.h * Math.PI) / 180; const local = (x, y, deg) => [j.f + x * Math.cos(h) - y * Math.sin(h), j.r + x * Math.sin(h) + y * Math.cos(h), j.h + deg];
  return [local(0, 0, 0), local(8, 0, 0), ...Array.from({ length: 9 }, (_, i) => { const a = ((i + 1) * Math.PI) / 18; return local(8 + 8 * Math.sin(a), 8 * (1 - Math.cos(a)), (i + 1) * 10); })]; };

export default [
  { id: 'J01', group: 'Jets', title: 'A cold jet rolls, turns and stops', from: 'J5, J6', status: 'SEEN', needs: 'jet',
    sees: 'The jet rolls 8 m, takes a quarter circle to the right, then comes back the same way tail first.', how: 'Jet with no fuel in the mission, told Start (DCS then shows it moving), placed each frame in the ship\'s frame by the hook.',
    run: s => move(s, j => [curve(j), curve(j).reverse()]) },
  { id: 'J02', group: 'Jets', title: 'A jet backs into its place', from: 'parking tail to the edge', status: 'SERVER', needs: 'jet',
    sees: 'The jet rolls backwards 12 m and returns.', how: 'The same, with places behind it.', run: s => move(s, j => [[ahead(j, 0), ahead(j, -12)], [ahead(j, -12), ahead(j, 0)]]) },
  { id: 'J03', group: 'Jets', title: 'A jet rides an elevator', from: 'J7, J8, J10', status: 'SEEN', needs: 'jet',
    sees: 'Stand the jet on the middle of elevator 2 first (J01/tow). It goes down with the elevator and up again.', how: "The jet keeps the surface under it: only the elevator is moved (S04).",
    run: async s => { for (const down of [true, false]) { await s.mission(`BAC_MENU.queueNative(u,2,${down},0) return net.lua2json({})`); await nap(28000); } } },
  { id: 'J04', group: 'Jets', title: 'A jet rolls in the hangar', from: 'J8, J9', status: 'SEEN', needs: 'jet',
    sees: 'The jet appears on the hangar floor, rolls 15 m and comes back up where it was.', how: 'The same placing with the height 10.7 m.',
    run: async s => { const j = await s.jet(); await s.roll(j, [[[-30, 0, 0], [-15, 0, 0]]], { up: 10.7 }); await nap(40000); await s.roll(j, [[[j.f, j.r, j.h], [j.f + 0.1, j.r, j.h]]], { up: 20.15 }); await nap(5000); } },
  { id: 'J05', group: 'Jets', title: 'Wings folded, canopy: move a part of a parked jet', from: 'unfold wings, ladder, canopy', status: 'UNTRIED', needs: 'jet', risky: true,
    sees: 'Watch the parked jet: a part (wing, canopy, hook, gear strut) moves for each number. Note which number does what.', how: 'MovingObject::setDrawArgumentValue (showextra.dll). DCS may write its own value back at once. Wings stay folded by themselves.',
    run: async s => { const j = await s.jet(); for (const a of [38, 8, 25, 21, 2]) { await s.note(`ARGUMENT ${a}`, 8); for (const v of [0.5, 1]) { console.log(a, await s.hook(`return S.x.arg(${j.id},${a},${v})`)); await nap(2500); } await s.hook(`return S.x.arg(${j.id},${a},0)`); await nap(3000); } } },
  { id: 'J06', group: 'Jets', title: 'An AI jet taxies to its catapult under its own power', from: 'launch list, AI', status: 'SEEN',
    sees: 'An AI jet taxies over the deck, wheels and nose gear steering, to the catapult.', how: "DCS's own deck taxi (the hook's deckTaxi sets it ready). Wings open by themselves at the catapult.",
    run: manual('Make crc-sync launch an AI jet (or use the recovery tanker before a window). Nothing of the demo moves it.') },
  { id: 'J07', group: 'Jets', title: 'An AI jet lands: wire, trap, taxi clear', from: 'recovery, tanker', status: 'SEEN',
    sees: 'Hook down, wire pays out and retracts, jet rolls back and clears.', how: "All DCS's own, wire and sound included (ADR 0225).", run: manual('Let the recovery tanker come home at the end of a window.') },
  { id: 'J08', group: 'Jets', title: 'The rescue helicopter starts, flies and lands', from: 'plane guard (ADR 0230)', status: 'UNTRIED',
    sees: 'Helicopter appears aft port, rotor turning, leaves over the port quarter, later lands.', how: 'crc-sync flies it (`orders: true` in the facility file).', run: manual('Trial of crc-sync\'s own rescue helicopter; see ADR 0230 and memory "carrier-facsfac".') },
];
