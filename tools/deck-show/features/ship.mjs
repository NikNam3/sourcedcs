// What the ship herself shows. DCS moves these parts; we only order them.
import { nap, q } from '../stage.mjs';

const LAMPS = [149, 790, 791, 792, 793, 794, 795, 796, 799, 801, 307, 308, 309, 310, 69, 797, 150];
const part = (s, what, a, b) => s.hook(`return S.d["do"](${s.ids.obj},${what},${a},${b})`);
const light = async (s, mode) => console.log('lights', mode, await s.lights(mode));
const lift = (s, no, isDown) => s.mission(`if not BAC_MENU or not BAC_MENU.queueNative then return net.lua2json({why="no elevator mod, or nobody has taken a slot since the restart"}) end
BAC_MENU.queueNative(u,${no},${isDown},0) return net.lua2json({ok=true})`);

export default [
  { id: 'S01', group: 'Ship', title: 'Deck lights: off, navigation, launch, recovery, automatic', from: 'fact deckLights (ADR 0236)', status: 'SEEN',
    sees: 'The flight deck floodlights and deck lamps change with each word.', how: 'Mission command a_set_carrier_illumination_mode(unit, -2 off, 0 nav, 1 launch, 2 recovery, -1 auto).',
    run: async s => { for (const [m, w] of [[-2, 'OFF'], [0, 'NAVIGATION'], [1, 'LAUNCH'], [2, 'RECOVERY'], [-1, 'AUTO']]) { await s.note(`LIGHTS ${w}`, 6); await light(s, m); await nap(7000); } } },
  { id: 'S02', group: 'Ship', title: 'Single deck lamps, one at a time', from: 'PRIFLY panel DECK LIGHTS (ADR 0236, not built)', status: 'UNTRIED',
    sees: 'One lamp or lamp group lights per number; the number is on your screen. Say which is which.', how: "Ship model arguments from her airbossLightControl table, woShip::setDrawArgumentValue. Lights mode OFF first, or the mode overwrites them.",
    run: async s => { await light(s, -2); await nap(3000); for (const a of LAMPS) { await s.note(`LAMP argument ${a}`, 5); await part(s, 0, a, 1); await nap(5000); await part(s, 0, a, 0); } await light(s, -1); } },
  { id: 'S03', group: 'Ship', title: 'Blast deflectors up and down', from: 'machine F (F2-F5)', status: 'SEEN',
    sees: 'Each of the four deflectors rises and lowers, about 5 s each way.', how: 'woShip::SetShieldFlag(i, up), i 0 to 3. Only 0 and 1 were seen before.',
    run: async s => { for (const i of [0, 1, 2, 3]) { await s.note(`DEFLECTOR ${i + 1} UP`, 8); await part(s, 2, i, 1); await nap(7000); await part(s, 2, i, 0); await nap(6000); } } },
  { id: 'S04', group: 'Ship', title: 'Elevator down and up, with fence and doors', from: 'machine E, jet J7-J10', status: 'SEEN',
    sees: 'Elevator 2 goes down in about 18 s and comes up again.', how: 'Server mod BAC_MENU.queueNative(ship, n, down). DCS\'s own setElevatorCommand is FAILED: its tower raises the elevator after 2 s.',
    run: async s => { await s.note('ELEVATOR 2 DOWN'); console.log(await lift(s, 2, true)); await nap(30000); await s.note('ELEVATOR 2 UP'); await lift(s, 2, false); await nap(20000); } },
  { id: 'S05', group: 'Ship', title: 'Lens: cut and wave-off lights', from: 'LSO, waveoff', status: 'UNTRIED',
    sees: 'The green cut lights, then the red wave-off lights of the lens (stand aft, port side).', how: 'woShip::setOLSCutAndWaveOffLights(cut, waveoff). No argument change was measured on the server; only eyes can tell.',
    run: async s => { for (const [a, b, w] of [[1, 0, 'CUT'], [0, 1, 'WAVE OFF'], [0, 0, 'OFF']]) { await s.note(`LENS ${w}`, 10); await part(s, 4, a, b); await nap(10000); } } },
  { id: 'S06', group: 'Ship', title: 'Lens: glide slope angle', from: 'recovery', status: 'UNTRIED',
    sees: 'The meatball moves as the glide slope is set to 4 degrees, then back to 3.5.', how: 'woShip::setOLSGlideslopeAngle. Never called before.',
    run: async s => { await s.note('GLIDE SLOPE 4.0', 10); await part(s, 5, 4.0, 0); await nap(10000); await part(s, 5, 3.5, 0); } },
  { id: 'S07', group: 'Ship', title: 'Ship\'s own wheel-chock flag', from: 'machine C', status: 'UNTRIED',
    sees: 'Anything at all at a parked jet\'s wheels (nothing is expected).', how: 'woShip::SetWheelchocksFlag(i, on). Nothing changed on the server.',
    run: async s => { for (const i of [0, 1, 2, 3]) await part(s, 3, i, 1); await nap(15000); for (const i of [0, 1, 2, 3]) await part(s, 3, i, 0); } },
];
