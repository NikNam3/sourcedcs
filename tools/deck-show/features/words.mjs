// What a player hears and reads. The sound files are inside the test mission (assets.py), so nothing is installed on a player's machine.
import { nap, q } from '../stage.mjs';

// crc-sync's calls (deck/crew/calls.js), and three of ours for single pilots
export const CALLS = {
  foul: 'Foul deck! Foul deck!', land: 'Land aircraft. Land aircraft.',
  recovery: 'On the flight deck. Aircraft recovery in fifteen minutes. Man all recovery stations.',
  start: 'On the flight deck. Time to start the go aircraft. Check your chocks and tie downs. Start them up.',
  launch: 'Stand clear of the catapults. Launch aircraft.', turn: 'On the flight deck. The ship is coming into a turn. Hold on to your aircraft.',
  pump: 'Pump the wire.', stuff: 'Stuff the wire.', clear: 'Clear!', back: 'Get back!',
};
const FILE = id => q(`l10n/DEFAULT/sdcs_${id}.ogg`);
const pilot = (s, unit, lua, ids = false) => s.mission(`local o={} for side=0,2 do for _,w in ipairs(coalition.getPlayers(side)) do ${unit ? `if w:getName()==${q(unit)} then ` : 'if true then '}local id=w:getID() ${lua} o[#o+1]=${ids ? 'id' : 'w:getName()'} end end end return net.lua2json(o)`);
const near = s => { const [f, r] = s.spot(); return s.mission(`local x,z=P(${f},${r}) return net.lua2json({lat=select(1,coord.LOtoLL({x=x,y=p.p.y+25,z=z})), lon=select(2,coord.LOtoLL({x=x,y=p.p.y+25,z=z})), x=x, z=z, y=p.p.y+25})`); };

export default [
  { id: 'M01', group: 'Screen', title: 'Text to one pilot', from: 'warnings, calls as text', status: 'SERVER', needs: 'player',
    sees: 'A line of text, only on your screen.', how: 'trigger.action.outTextForUnit.', run: async (s, o) => { console.log(await pilot(s, o.unit, 'trigger.action.outTextForUnit(id,"TAXI to catapult 2",10,true)')); await nap(8000); } },
  { id: 'M02', group: 'Screen', title: "A director's signal as a picture, only for that pilot", from: 'signals (P09 fallback), mark over a director', status: 'UNTRIED', needs: 'player',
    sees: 'Seven cards, top middle of your screen: ahead, stop, left, right, start engines, over to him, cut engines.', how: 'Mission trigger a_out_picture_u with a picture inside the mission. The argument order is not verified.',
    run: async (s, o) => { for (const p of ['ahead', 'stop', 'left', 'right', 'start', 'over', 'cut']) {
      for (const id of await pilot(s, o.unit, '', true)) console.log(await s.trigger(`a_out_picture_u(${id}, getValueResourceByKey('ResKey_sdcs_${p}_png'), 6, true, 0, '1', '0', 30, '1') return 'sent'`));
      await nap(7000); } } },
  { id: 'M03', group: 'Screen', title: 'A radio menu for the pilot (ready, take me out)', from: 'Z2 thumbs up', status: 'SERVER', needs: 'player',
    sees: 'Communication menu, F10 Other: "Deck: ready to taxi". Choosing it answers you.', how: 'missionCommands.addSubMenuForGroup.',
    run: async (s, o) => { console.log(await pilot(s, o.unit, `local g=w:getGroup():getID() missionCommands.removeItemForGroup(g,{"Deck: ready to taxi"}) missionCommands.addCommandForGroup(g,"Deck: ready to taxi",nil,function() trigger.action.outTextForGroup(g,"Deck: you are marked READY",8) end,nil)`)); await nap(30000); } },
  { id: 'A01', group: 'Audio', title: 'Flight deck calls, heard by everybody', from: 'calls.js: eight calls', status: 'UNTRIED',
    sees: 'Eight calls, one after another, each also as text. Do you hear them, how loud over the engine?', how: 'trigger.action.outSound with a file in the mission. Plays in the headphones, not from a place.',
    run: async s => { for (const id of Object.keys(CALLS).slice(0, 8)) { await s.note(`5MC: ${CALLS[id]}`, 8); await s.mission(`trigger.action.outSound(${FILE(id)}) return net.lua2json({})`); await nap(9000); } } },
  { id: 'A02', group: 'Audio', title: 'Whistle, "Clear!", "Get back!" for one pilot only', from: 'calls.js NEAR', status: 'UNTRIED', needs: 'player',
    sees: 'A whistle and two shouts that only you hear.', how: 'trigger.action.outSoundForUnit.',
    run: async (s, o) => { for (const id of ['whistle', 'clear', 'back']) { console.log(await pilot(s, o.unit, `trigger.action.outSoundForUnit(id,${FILE(id)})`)); await nap(3000); } } },
  { id: 'A03', group: 'Audio', title: "The ship's own loudspeakers, from where they are", from: '5MC', status: 'UNTRIED',
    sees: 'Stand on deck, canopy open: a DCS deck announcement from the speakers; louder near them?', how: 'woShip::startShipMessageSound (showextra.dll) with one of DCS\'s own message names.',
    run: async s => { await s.note('SHIP SPEAKERS: APU start time'); console.log(await s.hook(`return S.x.say(${s.ids.obj},"Effects/LoudspeakerMessages/LaunchOps_APU_StartTime")`)); await nap(15000); await s.hook(`return S.x.hush(${s.ids.obj})`); } },
  { id: 'A04', group: 'Audio', title: "Our own words from the ship's loudspeakers", from: '5MC', status: 'UNTRIED',
    sees: 'The same speakers say "Foul deck".', how: 'As A03 with the name of a file in the mission. Only works if a player\'s DCS looks there.',
    run: async s => { for (const name of ['l10n/DEFAULT/sdcs_foul', 'l10n/DEFAULT/sdcs_foul.ogg', 'sdcs_foul']) { await s.note(`SHIP SPEAKERS: ${name}`, 8); console.log(await s.hook(`return S.x.say(${s.ids.obj},${q(name)})`)); await nap(9000); } } },
  { id: 'A05', group: 'Audio', title: 'A synthesised voice on a radio frequency', from: 'Air Boss, LSO, Marshal voices', status: 'SERVER',
    sees: 'Tune SRS to 305.000 AM: "Four zero five, signal Charlie."', how: 'DCS-gRPC Transmit over SRS, as the ATIS does. Players need SRS.',
    run: async s => { const at = await near(s); await s.note('SRS 305.000 AM'); console.log(await s.dcs.radio('Four zero five, signal Charlie.', 305, 'MOTHER', { lat: at.lat, lon: at.lon, alt: at.y })); await nap(6000); } },
  { id: 'A06', group: 'Audio', title: 'A recorded call on the in-game radio, from the ship', from: 'radio without SRS', status: 'UNTRIED',
    sees: 'Tune a cockpit radio to 305.000 AM: "Stand clear of the catapults".', how: 'trigger.action.radioTransmission with a file in the mission, from the ship\'s place.',
    run: async s => { const at = await near(s); await s.note('COCKPIT RADIO 305.000 AM'); await s.mission(`trigger.action.radioTransmission(${FILE('launch')},{x=${at.x},y=${at.y},z=${at.z}},radio.modulation.AM,false,305000000,100) return net.lua2json({})`); await nap(8000); } },
  { id: 'A07', group: 'Audio', title: "DCS's own sounds and voices", from: 'launch, trap, LSO', status: 'SEEN',
    sees: 'Catapult, steam, wires, engines, the DCS LSO and ATC.', how: 'Nothing to build: they come with a real launch or trap (P10, J07). DCS\'s deck announcements can be switched off by each player and by the mission (speakers_enabled).' },
];
