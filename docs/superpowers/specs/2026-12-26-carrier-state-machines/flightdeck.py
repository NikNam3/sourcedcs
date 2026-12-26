"""The flight deck's machines, as in machines.py: cold jets, respot, players' spots, catapults, elevators. HANDLER is the aircraft handling officer.
Sources besides those of machines.py: G DCS Supercarrier Operations Guide, D tested or read in DCS (../CARRIER-HANDOFF.md)."""

FLIGHTDECK = [
 dict(id='J', name='Cold jet', sub='one for each parked jet nobody sits in', kind='stored', owner='HANDLER', where='ship fact <code>deckJets</code>', new=True,
  about='In DCS it is a display object tied to the ship, so crc-sync decides where it stands. It has no flight record. A player\u2019s jet is never one of these: DCS places it and its pilot moves it.',
  states=['STANDING', 'TOWED', 'RIDING', 'IN HANGAR', 'HANDED OVER'], start='STANDING', end=['HANDED OVER'], values='side number, type, place and heading on the ship, mark SPARE or DOWN',
  rows=[
  ('J1', '', 'STANDING', 'S', 'mission start: the jets the mission has put on the deck; the rest of the air wing is IN HANGAR', '', 'each gets a side number of the air wing', '', 'own'),
  ('J2', '', 'STANDING', 'S', 'a player has landed and left his jet on deck (A8)', '', 'a cold jet stands in its place, same type and side number', '', 'own'),
  ('J3', 'STANDING', 'TOWED', 'P', 'HANDLER drags it, or a respot moves it (B1)', 'a tractor is free (4), the way and the new place are free, no tow rule is broken', 'the display object goes; its old place is free at once, the new one is taken', '', 'M, N 7.1'),
  ('J4', 'TOWED', 'STANDING', 'S', 'its tow time is over', '', 'the display object stands in the new place. Nobody sees it move: step by step it flickers and the ship jumps', '', 'D'),
  ('J5', 'TOWED', 'STANDING', 'P', 'HANDLER: TOW STOP', '', 'it appears where the tow has got to, marked if it is in the way', '', 'M'),
  ('J6', 'STANDING', 'STANDING', 'P', 'HANDLER: SPARE, DOWN, or turned on the spot', '', 'a respot takes a DOWN jet below first', '', 'N 5.1'),
  ('J7', 'TOWED', 'RIDING', 'S', 'HANDLER pressed LOWER and it stands on the elevator', 'nothing else on that elevator', 'the elevator goes down (E1); the display object is taken away as it starts to move', '', 'M'),
  ('J8', 'RIDING', 'IN HANGAR', 'S', 'the elevator is down (E2)', '', 'it is in the hangar list', '', 'D'),
  ('J9', 'IN HANGAR', 'RIDING', 'P', 'HANDLER: RAISE', 'an elevator is free, and no spot kept for players is on it', 'the elevator goes down empty (E1) and comes up', '', 'M'),
  ('J10', 'RIDING', 'STANDING', 'S', 'the elevator is up (E4)', '', 'the display object is put on it; it stands on the elevator until it is towed on', '', 'M'),
  ('J11', 'STANDING', 'IN HANGAR', 'P', 'HANDLER: SPOT OPEN', '', 'taken away at once, for a pilot who is waiting for a spot', '', 'M'),
  ('J12', 'STANDING', 'HANDED OVER', 'S', 'a player appears with its side number, or takes it as a spare (also from IN HANGAR)', '', 'the display object goes; from now on it is an aircraft with a flight record', '', 'own'),
  ]),
 dict(id='B', name='Respot', sub='one for the ship', kind='stored', owner='HANDLER', where='ship fact <code>respot</code>', new=True,
  about='The cold jets change sides twice in each cycle. For a launch the bow and the spots for players are clear; for a recovery the landing area, the stern and the places beside the island.',
  states=['DECK SET', 'TOWING', 'STOPPED'], start='DECK SET', end=[], values='set for launch, recovery or both, jets still to be towed, latest time to begin',
  rows=[
  ('B1', 'DECK SET', 'TOWING', 'P', 'HANDLER: RESPOT LAUNCH, RECOVERY or BOTH', 'recovery: the last jet of the launch is off. Launch: the last jet is aboard', 'only jets in the way get a new place (J3); what finds none goes below (J7). BOTH: bow and landing area are clear, so more jets go below', '', 'N 5.10, 7.1'),
  ('B2', 'TOWING', 'DECK SET', 'S', 'the last tow is done', '', '', '', 'M'),
  ('B3', 'TOWING', 'STOPPED', 'S', 'the landing area becomes READY, or a catapult LAUNCHING, while jets are still to be towed', 'their way crosses what is in use', 'HANDLER sees which jets are left', '', 'own'),
  ('B4', 'STOPPED', 'TOWING', 'S', 'the way is clear again', '', '', '', 'own'),
  ]),
 dict(id='P', name='Player\u2019s spot', sub='one for each of DCS\u2019s spots 5 to 16', kind='measured', owner='nobody', where='worked out in <code>src/ship/deck/</code>', new=True,
  about='DCS puts a player on the lowest-numbered spot with nothing on it, and nobody can tell it otherwise. So we choose by what we leave free. The panel\u2019s PARKING lines are read from here.',
  states=['FREE', 'SHUT', 'IN USE'], start='FREE', end=[], values='number, types that fit, which one is next for a Hornet and for a Tomcat',
  rows=[
  ('P1', 'FREE', 'SHUT', 'S', 'a cold jet stands on it or is on its way there (J3), or a Tomcat stands on the spot beside it', '', '', '', 'D, G p. 100'),
  ('P2', 'SHUT', 'FREE', 'S', 'the cold jet or the Tomcat is gone', '', 'DCS can use it at once', '', 'D'),
  ('P3', 'FREE', 'IN USE', 'S', 'a player appears on it (A1), or parks there after landing', '', 'the next free one becomes next', '', 'D, G'),
  ('P4', 'IN USE', 'FREE', 'S', 'he has taxied off it, or is gone (A8)', '', '', '', 'G'),
  ]),
 dict(id='X', name='Room on deck', sub='what stands on each catapult and in the landing area', kind='measured', owner='nobody', where='worked out in <code>src/ship/deck/</code>', new=True,
  about='Is there room to launch or land. Whether anybody may do so is stored in Landing area and Catapult, and that is the Air Boss\u2019s (Landing area, Catapult).',
  states=['CLEAR', 'BLOCKED', 'JET ON IT'], start='CLEAR', end=[], values='side numbers of what stands there',
  rows=[
  ('X1', 'CLEAR', 'BLOCKED', 'S', 'a cold jet or a parked player stands in it', '', 'yellow within 15 min of its use; no jet is proposed for that catapult', '', 'M'),
  ('X2', 'BLOCKED', 'CLEAR', 'S', 'it is moved', '', '', '', 'M'),
  ('X3', 'CLEAR', 'JET ON IT', 'S', 'a jet to be launched stands on it (A9), or one has landed (A3)', '', 'STATUS shows ON CAT. If it was told another one, the plan follows the pilot and the others are proposed again', '', 'M, G'),
  ('X4', 'JET ON IT', 'CLEAR', 'S', 'it has launched (A2), left it, or cleared the landing area (A4)', '', '', '', 'M'),
  ]),
 dict(id='E', name='Elevator', sub='one for each of the four', kind='stored', owner='nobody, it serves the cold jets', where='<code>src/ship/deck/</code>', new=True,
  about='DCS moves its own elevators; the mod BAC on the server passes on our order. Without the mod this machine stays AT DECK, and jets only appear and disappear.',
  states=['AT DECK', 'GOING DOWN', 'AT HANGAR', 'GOING UP'], start='AT DECK', end=[], values='number, the jet it moves',
  rows=[
  ('E1', 'AT DECK', 'GOING DOWN', 'S', 'a jet to be lowered stands on it (J7), or one is to be raised (J9)', 'no player on it. Elevator 4: only while the landing area is CLOSED', '', '', 'D'),
  ('E2', 'GOING DOWN', 'AT HANGAR', 'S', '20 s after the order', '', '', '', 'D'),
  ('E3', 'AT HANGAR', 'GOING UP', 'S', 'done below', 'no player on it', 'we must send it up ourselves: the mod does that only for players', '', 'D'),
  ('E4', 'GOING UP', 'AT DECK', 'S', '27 s after the order', '', 'the way over it is free again', '', 'D'),
  ('E5', 'AT DECK', 'AT HANGAR', 'A', 'a player called it by the F10 menu', '', 'left alone until the mod has raised it; no jet is sent there', '', 'D'),
  ]),
]

EVENTS = [('A9', 'ON A CATAPULT', 'it stands on one', 'Catapult: JET ON IT (X3)')]

RULES = [
 ('Elevator 4 stays up while the landing area is FOUL or READY', 'waits', 'E, D', 'It is at the edge of the landing area: lowered, it leaves a hole there. A jet to be lowered or raised gets another elevator.'),
 ('No jet is sent across an elevator that is not AT DECK', 'waits', 'E, J, O', 'TAXI and tows wait until it is up again, or take another way.'),
 ('No tow through the landing area while it is READY, or over a catapult that is LAUNCHING', 'waits', 'J, B, D, Y', 'The deck stays ready as long as aircraft are airborne (CV NATOPS 7.1).'),
 ('Spots for players are kept free ahead of time: 5 to 8 before a launch, 5 and 6 before a recovery', 'automatic', 'B, P, J', 'DCS picks the spot the moment a player takes a slot; clearing it then is too late.'),
 ('A cold jet outside the areas of DCS\u2019s guide stands in the taxi route', 'marked yellow', 'J, B', 'DCS may find no way for a pilot who has landed (guide pp. 101 to 106). By hand it is allowed.'),
 ('The landing area does not become READY with a parked jet in the landing area', 'refused', 'D, X', 'Ready deck means landing area clear.'),
 ('A respot begins in time: before pilots appear for a launch, before the first landing for a recovery', 'warning', 'B, W', 'Yellow 5 min before the latest time, orange after it.'),
 ('With nobody on HANDLER the system does all of it', 'automatic', 'B, J, O', 'It only does what HANDLER could do by button. PRIFLY can open the panel and step in.'),
]

TROUBLE = [
 ('A pilot\u2019s jet breaks on deck', ['HANDLER presses DOWN. The flight stays in the launch list with NO JET (O13).', 'A SPARE of the same type is his; its side number goes on the record.', 'In DCS he takes another slot. The spare then goes and he appears (J12).', 'The broken one stays as a cold jet, DOWN.']),
 ('No spot is free for a player', ['DCS tells him his flight is delayed.', 'With nobody on HANDLER, the cold jet on the lowest spot that then fits is taken away (J11).', 'Else PARKING shows NONE, and HANDLER opens a spot.']),
 ('A pilot takes another catapult than told', ['DCS lets him. The plan follows him (X3).', 'Whoever was told that catapult is marked and gets another one.', 'He launches from where he is.']),
 ('The elevator mod is missing or broken', ['LOWER and RAISE still work: the jet only disappears or appears.', 'Everything else stays the same.']),
]
