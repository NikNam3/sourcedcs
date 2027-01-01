// Deck people. Walkers are DCS's own catapult crew (24, or 50 with the mission's deck crew option); standing figures are statics.
import { nap, q } from '../stage.mjs';
import { rig } from './machines.mjs';

const JACKETS = ['yellow', 'green', 'brown', 'blue', 'purple', 'red', 'white'];
const figure = livery => ({ type: 'us carrier tech', shape: 'carrier_tech_USA', category: 'Personnel', livery });
const SIGNS = ['Sign_TaxiFwd', 'Sign_TaxiFwd_L', 'Sign_TaxiFwd_R', 'Sign_SetBrakes', 'Sign_UnfoldWings', 'Sign_LowerLaunchBar'];

/** A white crate 3 m above a walker, which follows him: among fifty of them the human sees who is meant. */
async function mark(s, m) {
  const t = await rig(s, `over${m.k}`, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r]);
  await s.hook(`S.over("over${m.k}",{id=${t.id},man=${m.k},ship=${s.ids.obj},lower=${((t.lower ?? 2.48) - 3).toFixed(2)}}) return "marked"`);
}

/** The last `n` walkers of the list: the catapult crews'. */
export async function some(s, n) {
  const men = await s.men();
  if (men.length < n) throw new Error(`only ${men.length} walkers`);
  const picked = men.slice(-n);
  if (n <= 4) for (const m of picked) await mark(s, m);
  return picked;
}

export default [
  { id: 'P01', group: 'People', title: 'A man walks where he is told', from: 'movement M12, Go to', status: 'SEEN',
    sees: 'One man walks to the stage, with a real walk.', how: "CharacterMovable::move_command_world on DCS's own crew. One order per straight leg.",
    run: async s => { const [m] = await some(s, 1); await s.walk(m.k, s.spot()); await nap(30000); } },
  { id: 'P02', group: 'People', title: 'He faces the way he is told; stands and moves idly', from: 'director faces the jet', status: 'SEEN',
    sees: 'At the stage he turns to the bow, then aft.', how: 'The heading goes with the walk order.',
    run: async s => { const [m] = await some(s, 1); await s.walk(m.k, s.spot(), 0); await nap(25000); await s.walk(m.k, s.spot(1, 0), 180); await nap(10000); } },
  { id: 'P03', group: 'People', title: 'Walking people in their jacket colours', from: 'posts; idle pastimes (look a jet over, chains, fetch, wait, look out)', status: 'SEEN',
    sees: 'Four men walk to the stage and stand: which jackets? Expected among yellow, white, green, brown (blue, purple, red never walk).', how: "DCS's crew has these colours itself; every pastime is a walk and a wait.",
    run: async s => { const men = await some(s, 4); for (const [i, m] of men.entries()) { console.log(m.name); await s.walk(m.k, s.spot(0, i * 2), 90); } await nap(35000); } },
  { id: 'P04', group: 'People', title: 'Fifty people on deck', from: 'crew size', status: 'SERVER',
    sees: 'Fifty walking-crew figures about the deck (24 without the option). Any stutter or figure in the air?', how: 'Mission option Supercarrier deck_crew = true, set in the test mission by hand. This step counts them and walks five.',
    run: async s => { const men = await s.men(); await s.note(`${men.length} walkers on deck`); for (const [i, m] of men.slice(-5).entries()) await s.walk(m.k, s.spot(0, i * 2), 0); await nap(30000); } },
  { id: 'P05', group: 'People', title: 'Standing figures in all seven jacket colours (scenery, not crew)', from: 'posts (yellow, green, brown, blue, purple, red, white)', status: 'SERVER',
    sees: 'Seven figures in a row. Name each colour you see, left to right: yellow, green, brown, blue, purple, red, white.', how: 'addStaticObject "us carrier tech" with a livery, linked to the ship. Scenery only: they cannot walk, work or step aside, so they are not crew.',
    run: async s => { for (const [i, c] of JACKETS.entries()) console.log(c, await s.object(`jacket-${c}`, s.spot(i * 1.6, 0), { ...figure(c), deg: 90 })); await nap(20000); } },
  { id: 'P06', group: 'People', title: 'A ring of four talking', from: 'flow TALK (pastimes)', status: 'UNTRIED',
    sees: 'Four walk together and stand facing each other.', how: 'Four walk orders with headings to the middle.',
    run: async s => { const men = await some(s, 4); for (const [i, m] of men.entries()) { const a = i * 90; await s.walk(m.k, s.spot(1.2 * Math.cos((a * Math.PI) / 180), 1.2 * Math.sin((a * Math.PI) / 180)), a + 180); } await nap(35000); } },
  { id: 'P07', group: 'People', title: 'Twelve at once in a line (FOD walk)', from: 'flow FOD', status: 'UNTRIED',
    sees: 'A line abreast walks aft to forward, stops, walks on. Anyone hopping or left behind?', how: 'Walk orders, 12 m per leg. 50 need the mission with deck crew on.',
    run: async s => { const men = await some(s, 12); for (const leg of [0, 12, 24]) { for (const [i, m] of men.entries()) await s.walk(m.k, s.spot(leg, -12 + i * 2), 0); await nap(leg ? 14000 : 45000); } } },
  { id: 'P08', group: 'People', title: 'Men walk beside a driving tractor (wing walkers, team of a tow)', from: 'M10, M11, flow WATCH', status: 'SERVER',
    sees: 'Two men go along, one on each side, about a second late, without hopping.', how: 'A new order only when the last walk is over: long legs, never every second.',
    run: async s => { const t = await s.vehicle('tractor', 'P20_drivable', s.spot()); await nap(1200); await s.rider('tractor-load', t, { type: 'AS32-31A', category: 'ADEquipment' }); const men = await some(s, 2);
      for (const [i, m] of men.entries()) await s.walk(m.k, s.spot(0, i ? 3 : -3), 0); await nap(35000); await s.drive('tractor', t, [s.spot(), s.spot(20, 0)], { speed: 1.6 }); await nap(1000);
      for (const [i, m] of men.entries()) await s.walk(m.k, s.spot(20, i ? 3 : -3), 0); await nap(18000); } },
  { id: 'P09', group: 'People', title: 'Hand signals given by our people', from: 'machine I (I2-I15), flows G, N, V', status: 'UNTRIED', risky: true,
    sees: 'A man before you shows come ahead, left, right, brakes, unfold wings, lower launch bar, 10 s apart. Which do you see?', how: 'The stop animation of a walk is sent to players by name (gestures/REPORT.md, never sent yet). set_animation is FAILED: players see nothing and one call froze DCS. Run on an empty server first.',
    run: async (s, o) => { const [m] = await some(s, 1); const k = o.man ?? m.k; await s.walk(k, s.spot()); await nap(30000); for (const [g, name] of SIGNS.entries()) { await s.note(`SIGNAL ${name}`, 9); console.log(await s.sign(k, g)); await nap(10000); } } },
  { id: 'P10', group: 'People', title: "Hand signals and launch, by DCS's own catapult crew", from: 'flow S, WITH DCS', status: 'SEEN', needs: 'ai', risky: true,
    sees: 'The crew takes the AI jet: whites to the wings, holdback fitted, director signals, launch, all walk home.', how: 'wCarrierCrew set_LA (which jet) then set_operation_allowed. DCS plays everything, night wands and holdback bar included. Give the jet with --ai NAME --cat 1..4.',
    run: async (s, o) => { const ai = await s.mission(`local w=Unit.getByName(${q(o.ai)}) return net.lua2json({id=w and w.id_})`); if (!ai.id) throw new Error('no such AI jet');
      const cat = o.cat - 1;
      console.log(await s.hook(`return S.d.assign(${s.ids.obj},${cat},${ai.id},1)`)); console.log(await s.hook(`return S.d.crew(${s.ids.obj},${cat},1)`)); await nap(150000);
      await s.hook(`return S.d.crew(${s.ids.obj},${cat},0)`); await s.hook(`return S.d.assign(${s.ids.obj},${cat},0,1)`); } },
  { id: 'P11', group: 'People', title: 'Night: wands and jacket lights', from: 'directors at night', status: 'UNTRIED',
    sees: 'At night: do the walking crew carry lit wands or lamps?', how: "DCS's crew has light attachments it switches on for its own signals (GroundCrew.lua). Ours are only as DCS shows them; set the mission to night.",
    run: async s => { const [a, b] = await some(s, 2); await s.walk(a.k, s.spot()); await s.walk(b.k, s.spot(0, 2)); await nap(30000); } },
  { id: 'P12', group: 'People', title: 'LSOs on their platform, hook runners at the wires', from: 'flow R', status: 'UNTRIED',
    sees: 'Two men walk to the LSO platform (port, aft) and two to the wires. Do they stand on something, or in the air or deck?', how: 'Walk orders. The platform is lower than the deck: the walk order is at deck height.',
    run: async s => { const [a, b, c, d] = await some(s, 4); await s.walk(a.k, [-110, -30], 180); await s.walk(b.k, [-112, -30], 180); await s.walk(c.k, [-70, -2], 0); await s.walk(d.k, [-70, 2], 0); await nap(45000); } },
  { id: 'P13', group: 'People', title: 'Standing figures in the hangar (scenery, not crew)', from: 'crew in the hangar', status: 'UNTRIED',
    sees: 'In the hangar: three figures on the floor, not floating, not sunk.', how: 'Statics linked to the ship with the height of the hangar. Scenery only.',
    run: async s => { for (const [i, c] of ['yellow', 'green', 'brown'].entries()) console.log(await s.mission(`local x,z=P(${-20 + i * 2},0) coalition.addStaticObject(u:getCountry(),{name="SHOW-hangar-${i}",type="us carrier tech",shape_name="carrier_tech_USA",category="Personnel",livery_id=${q(c)},x=x,y=z,alt=p.p.y+10.6,heading=yaw,linkUnit=u:getID(),linkOffset=true,offsets={x=${-20 + i * 2},y=0,z=0,angle=0}}) local o=StaticObject.getByName("SHOW-hangar-${i}") return net.lua2json({up=o and o:getPoint().y-p.p.y})`)); await nap(30000); } },
  { id: 'P14', group: 'People', title: 'A crewman kneels, and shows thumbs up kneeling', from: 'chains, chocks, bar on the nose gear', status: 'UNTRIED', risky: true,
    sees: 'One man kneels (two ways), then shows thumbs up on one knee. Does he stay down, or stand up again at once?', how: "DCS's own animations CrouchU_Loop, CrouchM_Loop, CrouchU_SignOk (GroundCrew.lua), sent the same way as the hand signals (P09). Never sent.",
    run: async s => { const [m] = await some(s, 1); await s.walk(m.k, s.spot()); await nap(30000); for (const [no, w] of [[6, 'KNEEL 1'], [7, 'KNEEL 2'], [8, 'THUMBS UP']]) { await s.note(w, 14); console.log(await s.sign(m.k, no)); await nap(15000); } } },
  { id: 'P15', group: 'People', title: 'A crewman runs', from: 'crash, late launch', status: 'UNTRIED', risky: true,
    sees: 'One man walks 20 m, then is sent back fast. Does he run on your screen, glide, or walk? The speeds the server measured are printed.',
    how: "No run order is known. DCS's walking keeps a highest speed of 1.76 m/s; native/pace.c raises that number to 3.8 in the server's memory, and puts it back. Whether your DCS shows a run is what this shows.",
    run: async s => { const [m] = await some(s, 1); await s.walk(m.k, s.spot(), 0); await nap(30000);
      const go = async (word, to) => { await s.note(word, 15); await s.walk(m.k, to, 0); const at = async () => (await s.men())[m.k]; await nap(2000); const a = await at(); await nap(3000); const b = await at();
        console.log(word, (Math.hypot(b.f - a.f, b.r - a.r) / 3).toFixed(2), 'm/s on the server'); await nap(12000); };
      await go('WALK', s.spot(20, 0));
      try { console.log(await s.hook(`return S.d.pace(${s.ids.obj},${m.k},3.8)`)); await go('RUN', s.spot()); } finally { console.log(await s.hook(`return S.d.pace(${s.ids.obj},${m.k},0)`)); } } },
  { id: 'P16', group: 'People', title: 'A walking crewman on the hangar floor', from: 'crew in the hangar', status: 'UNTRIED',
    sees: 'One man sent to the hangar: does he get there and walk on the floor, or stay up, sink or hang in the air?', how: 'A walk order with the height of the hangar floor (10.7 m). Never tried.',
    run: async s => { const [m] = await some(s, 1); await s.walk(m.k, [-30, 0], 0, 10.7); await nap(30000); await s.walk(m.k, [-15, 0], 0, 10.7); await nap(20000); } },
];
