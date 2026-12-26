# 0221: Simulated aircraft are moved on the ground on our word, and take off

**Status.** Built (2026-12-26) on branch `arrivals-path`, for the human's test in DCS. [SOURCE-DEFINED]: the trials of 2026-12-26 and the human's order after them
("implement the ground traffic based on what we found out today … arrivals, ground traffic and departures"). Everything is off as shipped.

## Context

DCS lands an arrival and then taxis it where it likes ([0218](0218-dcs-lands-an-arrival-and-its-pilot-goes-around.md)). No script function gives an AI aircraft a taxi route, stops it or
holds it short, so ground control and the tower had nothing to say to it, and there were no departures. DCS keeps that route in the aircraft itself, and there it can be written.

## Decision

1. **DCS drives, over a way of ours.** A small hook with a DLL (`tools/dcs-ground/`) writes our way into the taxi route DCS's AI already has, keeps the aircraft
   from being faster than it may be to stop where it must, and tells DCS's own tower with DCS's own function that it is taxiing in, so that others may land meanwhile. Nothing is steered or patched, and no protected
   file is opened: exported functions by name, and data of the aircraft itself.
2. **crc-sync decides, the hook obeys.** One order holds everything an aircraft is to do: its way, how far along it, and whether it may take off. crc-sync works it out
   every second (`src/ground/`) and sends it when it changed. The hook knows no strip and no rule. Four questions in JSON over DCS-gRPC's `HookService.Eval`: `hello`, `drive`, `look`, `forget`; `hello` carries a version. The
   deck of a carrier can use the same four.
3. **Without the hook everything is as before.** It is asked for, never assumed: no answer for 5 s, and arrivals taxi as DCS likes, and no departure is made.
4. **A field's taxiways are a file**, `config/ground/<field>.json`: lines with their letters and DCS's parking places, made with `crc-sync/tools/taxiways/`. A field without one has no ground traffic. No field is named in code.
5. **The strip is the order.** `T A B 05` is the way, `HP` and `X HP` stop it and let it go on, `CR 05` lets it cross, `W 05` and `TO 05` are the runway (3-7-2, 3-9-4, 3-9-10). It stops short of every runway it was not
   cleared over (3-7-2 c) whether the word was typed or not. A route no taxiway leads over is `UNABLE_TAXI`. When it stands short of the runway the world types `holdShort`.
6. **Where nobody works, the pilot goes by itself** (AIM 4-1-9): taxi with nobody at ground control, cross, enter and take off with nobody at the tower, once the runway is free and nobody is within 8 NM on final.
7. **They keep apart by themselves**, as pilots do: 30 m behind another on their way, and where two ways meet the nearer one goes first.
8. **A departure is a filed flight.** The traffic files an ordinary DD1801 in the SOT, so it posts, is cleared and is handed on like a player's. A strip of ours without an aircraft gets one, cold, in a free parking
   place it fits into. Its engines start with its clearance. The two steps know nothing of each other, so a restart loses nothing.
9. **No departure while a player is on the ground at the field** (human).
10. **The automatic Center** works a departure at the field's empty Positions: clearance as filed, the filed altitude, and handoffs on to itself. It says nothing about taxi and takeoff (6).
11. **The pilot talks**: asks for its clearance, to taxi, and says it is ready; reads back taxi, hold short, cross, line up, takeoff (AIM 4-2-3, 4-3-18).

## The runway end

DCS takes off only from the end it chose itself. Sent to the other one, an F-16 lined up there, turned round and ran off the end (2026-12-26). So the hook does not take a way there (`OTHER_END`), the aircraft stays in its
place, and from then on until the next mission the pilot is unable that end (`UNABLE_RUNWAY`), as for landings. With nobody at ground control or the tower it takes the other end by itself. The aircraft that finds it out has only started its engines by then.

DCS's tower has a function that gives an aircraft a runway (`woATC::setRunwayNumberToClient`). It may be the way out, for landings too. The first attempt to read the runways beside it crashed DCS (a result bigger than expected), so it is not
in the product; it is to be tried with the human there.

## Does this duplicate anything?

Searched in the code:

| New | What there is | |
|---|---|---|
| `config/ground/` | a facility file's `taxiways` | kept apart: that key names areas for the runway safety logic and switches it on; it has no lines, unnamed lanes or parking places |
| `src/ground/route.js`, `how-far.js` | `traffic/fly.js`, `look-ahead.js` | those fly; nothing there knows a network |
| who is on the runway | `alerts/runway-occupancy.js` through `traffic/runway-watch.js` | used, extended by final and by who is on the ground |
| filing a departure | `flight-runtime/plans/file-stereo.js` | the same send to the SOT; posting is the existing plan link |
| the way out | `draw-route.js` | its points, corners and checks are used |
| the ends DCS does not use | `landing-ends.js` | used, a second one for takeoffs: whether both are always the same end is not known |
| what a departure says | `phrases.js`, `saying.js` | extended |

## Seen in DCS on 2026-12-26 (F-16, Incirlik)

| | |
|---|---|
| An arrival sent to a parking place over taxiways of our choice while it rolled off the runway | followed within 1 m, parked within 0.4 m, engine off by itself |
| A departure held in its place, taxied by us, stopped at an ordered metre | 0.05 m off; way within 0.3 m |
| Released at the hold line | lined up, took off and climbed as always |
| The tower's status changed before DCS let the aircraft out of its place | it never moves again: the hook leaves those alone |

**Not tried yet:** other types than the F-16, several at once, a takeoff after line up and wait (one that had stood lined up did not go), a way with too few of DCS's points (`NO_ROOM`: DCS's own way is kept and still stopped by our word),
how it looks to other players.

## Left out

Pushback and towing, the carrier's deck, progressive taxi, follow and give way to a named aircraft, intersection departures.
