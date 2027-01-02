// Tractors, carts and other things that stand or roll. All DCS's own objects; no mod is needed.
import { nap, q } from '../stage.mjs';
import { some } from './people.mjs';

const TRACTOR = { type: 'AS32-31A', category: 'ADEquipment' };
const HIDDEN = 'P20_drivable';
const CART = 'MJ-1_drivable';
// from mods the mission already requires (SAM Sites Asset Pack, VPC): a mod's object is made without a shape name
const BAR = { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' };
const LOADS = ['VPC-NATO-AIM-9M CART', 'VPC-NATO-GBU-31 CART', 'VPC-NATO-AGM-88 CART'];

// Beside the island: a truck created here carries its load about 7.4 m up and keeps it there, so it runs that deep inside the ship and nothing of it shows.
const NEST = [-56, 30];
/** A hidden vehicle with a static riding on it, at a spot of the stage. */
export async function rig(s, name, load, at, { base = HIDDEN, deg = 0 } = {}) {
  let v;
  // sometimes the truck made beside the island does not come up raised: then it would show above the deck, so it is made again
  for (let tries = 1; ; tries++) {
    v = await s.vehicle(name, base, NEST, deg);
    await nap(2000);
    console.log(name, await s.rider(`${name}-load`, v, load), 'sunk', v.lower);
    if (v.lower > 5) break;
    await s.hook(`S.movers["${name}"]=nil return "dropped"`);
    await s.mission(`local o=StaticObject.getByName("SHOW-${name}-load") if o then o:destroy() end local g=Group.getByName("SHOW-${name}") if g then g:destroy() end return net.lua2json({})`);
    if (tries === 4) throw new Error(`${name}: no raised truck after ${tries} tries`);
    await nap(3000);
  }
  await s.drive(name, v, [at, at], { speed: 0 });
  await nap(500);
  return v;
}
const box = (s, df, dr, wide = 8) => [s.spot(df, dr), s.spot(df + 12, dr), s.spot(df + 12, dr + wide), s.spot(df, dr + wide), s.spot(df, dr)];

const tractorRound = async s => {
  const t = await rig(s, 'tractor', TRACTOR, s.spot());
  await s.note('TRACTOR drives a square');
  await s.drive('tractor', t, box(s, 0, 0)); await nap(25000);
};

/** One still object, then what to look for. */
const stand = (id, group, title, from, status, sees, how, things) => ({ id, group, title, from, status, sees, how,
  run: async s => { let n = 0; for (const [type, opts] of things) console.log(type, await s.object(`${id}-${n}`, s.spot(0, n++ * 6), { type, ...opts })); await nap(20000); } });

export default [
  { id: 'T01', group: 'Tractor', title: 'A tractor drives alone, turns, stops', from: 'machine K, movement M12', status: 'SEEN',
    sees: 'A grey Navy tractor drives a square, smoothly, on the deck.', how: 'Static AS32-31A rides on a hidden ground vehicle (P20_drivable, set 2.48 m into the deck) that we report to each player 10 times a second.',
    run: tractorRound },
  { id: 'T02', group: 'Tractor', title: 'A tractor tows a jet', from: 'flow T, J5', status: 'SEEN', needs: 'jet',
    sees: 'The tractor stays on the nose while the jet rolls 25 m and turns.', how: 'The jet is moved by the hook (deck.lua); the tractor is placed from the jet\'s place each tick.',
    run: async s => towing(s, false) },
  { id: 'T03', group: 'Tractor', title: 'A tractor pushes a jet back, tail first', from: 'flow T', status: 'UNTRIED', needs: 'jet',
    sees: 'The jet rolls backwards, the tractor pushing at the nose.', how: 'As T02 with the legs behind the jet.', run: async s => towing(s, true) },
  { id: 'T04', group: 'Tractor', title: 'Six tractors at once', from: 'crew: five tugs and one standby', status: 'UNTRIED',
    sees: 'Six tractors drive squares together. Smooth, or do they stutter?', how: 'T01 six times: 60 reports a second to each player.',
    run: async s => { const all = []; for (let i = 0; i < 6; i++) all.push(await rig(s, `tractor${i}`, TRACTOR, s.spot(0, -16 + i * 6))); for (let i = 0; i < 6; i++) await s.drive(`tractor${i}`, all[i], box(s, 0, -16 + i * 6, 5)); await nap(30000); } },
  { id: 'T05', group: 'Tractor', title: 'A driver on the tractor', from: 'post DRIVER', status: 'UNTRIED',
    sees: 'Is there a man sitting or standing on the driving tractor, at a sensible height?', how: 'A second static (a deck figure) linked to the same hidden vehicle.',
    run: async s => { const t = await rig(s, 'tractor', TRACTOR, s.spot()); console.log(await s.rider('driver', t, { type: 'us carrier shooter', shape: 'carrier_shooter', category: 'Personnel', livery: 'yellow' })); await s.drive('tractor', t, box(s, 0, 0)); await nap(25000); } },
  { id: 'T06', group: 'Tractor', title: 'A tractor on the hangar floor', from: 'J8, tows in the hangar', status: 'UNTRIED',
    sees: 'Go to the hangar: a tractor drives there, on the floor.', how: 'As T01, reported 11.5 m lower (the floor is at 10.6 m).',
    run: async s => { const t = await rig(s, 'tractor', TRACTOR, [-40, 0]); await s.drive('tractor', t, [[-40, 0], [-10, 0], [-40, 0]], { lower: 2.48 + 9.55 }); await nap(35000); } },
  { id: 'T07', group: 'Tractor', title: 'Tractor engine sound', from: '-', status: 'UNTRIED',
    sees: 'Stand beside the driving tractor with the canopy open: do you hear an engine?', how: 'DCS gives its ground vehicles their own sound; nothing to add if it does.', run: tractorRound },
  { id: 'W01', group: 'Weapons', title: 'Empty weapons cart rolls; the MJ-1 weapons loader drives', from: 'flow L, K2', status: 'UNTRIED',
    sees: 'A low empty weapons trailer rolls out and back, and beside it the loader drives.', how: 'ERO_MHU-141 (a required mod) on a hidden vehicle; the loader is DCS\'s MJ-1_drivable, seen itself.',
    run: async s => { const c = await rig(s, 'cart', { type: 'ERO_MHU-141', shape: null, category: 'Fortifications' }, s.spot()); const l = await s.vehicle('loader', CART, s.spot(0, -5)); await nap(1200);
      await s.drive('cart', c, [s.spot(), s.spot(15, 0), s.spot()], { speed: 1.2 }); await s.drive('loader', l, [s.spot(0, -5), s.spot(15, -5), s.spot(0, -5)], { speed: 1.2, lower: 0 }); await nap(28000); } },
  { id: 'W02', group: 'Weapons', title: 'Loaded weapons carts: Sidewinders, JDAM, HARM', from: 'W1-W3', status: 'UNTRIED',
    sees: 'Three carts with weapons on them roll to a place; there the load vanishes.', how: "VPC's loaded carts (a required mod) each riding on a hidden vehicle; destroyed when \"loaded\".",
    run: async s => { for (const [i, type] of LOADS.entries()) { const v = await rig(s, `load${i}`, { type, shape: null, category: 'Fortifications' }, s.spot(0, i * 4)); await s.drive(`load${i}`, v, [s.spot(0, i * 4), s.spot(12, i * 4)], { speed: 1.2 }); }
      await nap(20000); await s.mission(`for i=0,2 do local o=StaticObject.getByName("SHOW-load"..i.."-load") if o then o:destroy() end end return net.lua2json({})`); await nap(8000); } },
  { id: 'V01', group: 'Vehicles', title: 'Fire and crash truck driving', from: 'flow CRASH', status: 'UNTRIED',
    sees: 'The red truck drives a square. Does anything of the hidden vehicle show?', how: 'Static AS32-p25 on the hidden vehicle.',
    run: async s => { const t = await rig(s, 'fire', { type: 'AS32-p25', category: 'ADEquipment' }, s.spot()); await s.drive('fire', t, box(s, 0, 0)); await nap(25000); } },
  { id: 'V02', group: 'Vehicles', title: 'Forklift driving', from: '-', status: 'UNTRIED', sees: 'A forklift drives a square.', how: 'Static CV_59_H60 on the hidden vehicle.',
    run: async s => { const t = await rig(s, 'fork', { type: 'CV_59_H60', category: 'ADEquipment' }, s.spot()); await s.drive('fork', t, box(s, 0, 0)); await nap(25000); } },
  stand('V03', 'Vehicles', 'Crash crane standing by', 'crash', 'UNTRIED', 'The crash crane stands on deck.', 'Static linked to the ship.', [['AS32-36A', { category: 'ADEquipment' }]]),
  stand('V04', 'Vehicles', 'Start cart', 'start crew', 'UNTRIED', 'A start cart (huffer) stands beside the place.', 'Static linked to the ship.', [['AM32a-60_02', { shape: 'M92_AM32a-60_02', category: 'Fortifications' }]]),
  { id: 'V05', group: 'Vehicles', title: 'Fire and smoke on deck', from: 'flow CRASH', status: 'UNTRIED',
    sees: 'Smoke and fire at the stage. Does it stay put while the ship sails? (Expected: no, it stays over the sea.)', how: 'trigger.action.effectSmokeBig, stopped again after 20 s. A real crash brings DCS\'s own fire, which stays with the ship.',
    run: async s => { const [f, r] = s.spot(); await s.mission(`local x,z=P(${f},${r}) trigger.action.effectSmokeBig({x=x,y=p.p.y+20.2,z=z},1,0.5,"SHOW-fire") return net.lua2json({})`); await nap(20000); await s.mission('trigger.action.effectSmokeStop("SHOW-fire") return net.lua2json({})'); } },
  stand('C01', 'Chocks', 'Chocks at the wheels (stand-ins)', 'machine C', 'UNTRIED', 'Two small things on the deck: which of them could pass as a chock? Each appears and vanishes as a chock would.',
    'DCS has no chock object. Small statics appear and vanish at the wheels (players see that; moved statics they do not).', [['Toolbox01', { category: 'Fortifications' }], ['Black_Tyre_RF', { shape: 'H-tyre_B_RF', category: 'Fortifications' }]]),
  { id: 'B01', group: 'Tow bar', title: 'Tow bar: in the rack, rolled by two, on a jet', from: 'machine H (H1-H18)', status: 'UNTRIED', needs: 'jet',
    sees: 'A tow bar lies on deck; two men roll it 10 m; then it sits between the tractor and the nose of a towed jet. Does it point the right way and reach both ends?',
    how: "CAM_TOW_Bar01 (Civil Aircraft Mod, added as a structure, so it rides a hidden truck; the mod is not required by the mission). The ERO bar is a ground unit and does not ride.",
    run: async s => { const bar = await rig(s, 'bar', BAR, s.spot()); await nap(12000); const men = await some(s, 2);
      for (const [i, m] of men.entries()) await s.walk(m.k, s.spot(0, i ? 1 : -1), 0); await nap(30000); await s.drive('bar', bar, [s.spot(), s.spot(10, 0)], { speed: 1.2 }); await nap(1000);
      for (const [i, m] of men.entries()) await s.walk(m.k, s.spot(10, i ? 1 : -1), 0); await nap(15000); await towing(s, false, bar); } },
  { id: 'C02', group: 'Chocks', title: 'Chains: a man kneels at a main wheel', from: 'flow CHAINS', status: 'UNTRIED', needs: 'jet', risky: true,
    sees: 'A man walks to a main wheel of the parked jet and kneels there. There are no chains to see.', how: 'Walk order, then the kneeling animation of P14.',
    run: async s => { const j = await s.jet(); const [m] = await some(s, 1); await s.walk(m.k, beside(j, -1, 2.2), j.h - 90); await nap(35000); console.log(await s.sign(m.k, 6)); await nap(15000); } },
  { id: 'H01', group: 'Fuel', title: 'Fuelling: a man kneels at the fuel port, one stands at the station', from: 'machine O', status: 'UNTRIED', needs: 'jet', risky: true,
    sees: 'One man at the right side of the nose kneels, one stands at the deck edge. No hose.', how: 'As C02. No hose object is known.',
    run: async s => { const j = await s.jet(); const [a, b] = await some(s, 2); await s.walk(a.k, beside(j, 4, 2), j.h - 90); await s.walk(b.k, [j.f, 30], -90); await nap(45000); console.log(await s.sign(a.k, 7)); await nap(15000); } },
  { id: 'W03', group: 'Weapons', title: "A player's jet is rearmed", from: 'W3', status: 'SEEN',
    sees: "The weapons appear on the player's own jet.", how: "DCS's own ground crew, from the radio menu. Nothing to build.", run: async () => console.log("\n  Rearm your own jet from the ground crew menu.\n") },
  { id: 'W04', group: 'Weapons', title: "Weapons and a tank appear on one of our parked jets", from: 'W3', status: 'UNTRIED', needs: 'jet', risky: true,
    sees: 'The jet vanishes for about 2 s and stands there again with two Sidewinders and a centre tank (a Hornet).',
    how: 'The jet is removed and made again from its mission data with a payload, then put back. Changing it in place would be better: no script call for that is known, still to be looked for in DCS.',
    run: async s => { const j = await s.jet(); console.log(await s.mission(`local name=${q(s.jetName)}
local function copy(t) if type(t)~="table" then return t end local o={} for k,v in pairs(t) do o[k]=copy(v) end return o end
for _,c in ipairs(env.mission.coalition.blue.country) do for _,g in ipairs((c.plane or {}).group or {}) do if env.getValueDictByKey(g.name)==name then
 local d=copy(g) d.name=name d.lateActivation=nil local x=d.units[1] x.name=env.getValueDictByKey(x.name)
 if x.type~="FA-18C_hornet" then return net.lua2json({why="take a Hornet"}) end
 x.payload.pylons={[1]={CLSID="{6CEB49FC-DED8-4DED-B053-E1F033FF72D3}"},[5]={CLSID="{FPU_8A_FUEL_TANK}"},[9]={CLSID="{6CEB49FC-DED8-4DED-B053-E1F033FF72D3}"}}
 local old=Group.getByName(name) if old then old:destroy() end
 timer.scheduleFunction(function() coalition.addGroup(c.id,Group.Category.AIRPLANE,d) end,nil,timer.getTime()+2) return net.lua2json({ok=true}) end end end
return net.lua2json({why="not in the mission"})`)); await nap(8000); const back = await s.jet();
      await s.roll(back, [[[j.f, j.r, j.h], [j.f + 0.1, j.r, j.h]]], { up: 20.15 }); await nap(15000); } },
];

/** A place `ahead` and `right` of a jet's middle, in its own directions. */
const beside = (j, ahead, right) => { const h = (j.h * Math.PI) / 180; return [j.f + ahead * Math.cos(h) - right * Math.sin(h), j.r + ahead * Math.sin(h) + right * Math.cos(h)]; };

// from the jet's middle, set by eye on the deck (2027-01-01): the bar's origin 5.5 m ahead, the tug 8.8 m
const BAR_AT = 5.55, TUG_AT = 8.8, SIDE = 0.46; // the last the human fitted by eye, jet straight
async function towing(s, isBack, rolled) {
  const j = await s.jet();
  const h = (j.h * Math.PI) / 180;
  const to = m => [j.f + m * Math.cos(h), j.r + m * Math.sin(h), j.h];
  // a vehicle made right under the nose is not drawn by a player's DCS: it appears 12 m ahead and drives up
  const ahead = m => [j.f + m * Math.cos(h) - SIDE * Math.sin(h), j.r + m * Math.sin(h) + SIDE * Math.cos(h)];
  const t = await rig(s, 'tractor', TRACTOR, ahead(TUG_AT + 12), { deg: j.h + 180 });
  const bar = rolled ?? await rig(s, 'bar', BAR, ahead(BAR_AT + 12), { deg: j.h + 180 });
  await s.drive('tractor', t, [ahead(TUG_AT + 12), ahead(TUG_AT)], { speed: 1.5 });
  await s.drive('bar', bar, [ahead(BAR_AT + 12), ahead(BAR_AT)], { speed: 1.5 });
  await nap(11000);
  await s.hook(`S.tow("tractor",{id=${t.id},jet=${j.id},lower=${t.lower ?? 2.48},gear=0,bar=${TUG_AT},side=${SIDE}}) return "towing"`);
  await s.hook(`S.tow("bar",{id=${bar.id},jet=${j.id},lower=${bar.lower ?? 2.48},gear=0,bar=${BAR_AT},side=${SIDE}}) return "towing"`);
  await s.note(isBack ? 'PUSH BACK 20 m' : 'TOW 20 m and back');
  const legs = isBack ? [[to(0), to(-20)], [to(-20), to(0)]] : [[to(0), to(20)], [to(20), to(0)]];
  console.log(await s.roll(j, legs));
  await nap(45000);
}
