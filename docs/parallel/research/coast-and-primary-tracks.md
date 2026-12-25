# Lost radar returns, coasting and primary-only targets: what the FAA texts say

Research for the primary-only tracker (the human, 2026-12-24: "as it works IRL for FAA software"). It decides nothing; the plan does.
The display side of a coasting track (`CST`, the symbol, the Coast/Suspend list) is in `stars.md` §2 and §4.

## Sources

| Tag | Source | Weight |
|---|---|---|
| [CC 5-3], [CC 5-1] | FAA Order **JO 7110.65CC**, chapter 5 sections 3 and 1, whole sections pasted by the human on 2026-12-24 (the FAA site refuses automated requests, 403) | the rule. Newer than the 7110.65BB our code and `stars.md` cite: 5-3-1 to 5-3-9 and 5-1-1 to 5-1-9 were read in CC, no other paragraph |
| [311B] | FAA Order **JO 7110.311B**, 15 May 2012, "Procedural Guidance for FAA Order JO 7110.65 following ERAM Implementation", its Appendix A, pasted the same way | FAA text, but old: it was to be merged into 7110.65, so its paragraph numbers (5-14-7 …) are of its time |
| [vNAS] | docs.virtualnas.net/crc/stars and /crc/eram | a simulator's manual, not the FAA |

## What the FAA texts say

**The label keeps the identity, until it coasts or sits on the wrong target** [CC 5-3-4 b, c, TERMINAL]
> Use the data block to maintain target identity unless it is in a coast status or displaced from the appropriate target.
> A displaced data block must be updated at all times.

So a label on the wrong target is a known state of the real system, and putting it right is the controller's duty.

**Doubt about the identity** [CC 5-3-5]
> Use more than one method of identification when proximity of targets, duplication of observed action, or any other circumstances cause doubt as to target identification.
> If identification is questionable for any reason, take immediate action to re-identify the aircraft or terminate radar service.

En route also: "Ensure that all primary targets are displayed when radar identification is lost or is questionable" (b 2). The doubt is
the controller's; no text names a system warning for it.

**Identifying a primary-only target** [CC 5-3-2]: a departure seen within 1 mile of the runway end after a rolling notification; a target whose
place agrees with the pilot's position report over a fix and whose track agrees with the heading or route; or an identifying turn of 30
degrees or more that only one aircraft makes. All three are the controller's observation.

**When the automation's word is enough** (this differs)
- En route: identified "when the full data block is automatically associated with the target symbol of an aircraft that is squawking a
  discrete code assigned by the computer" [CC 5-3-3 d].
- Terminal: an auto-acquired aircraft counts as identified only when the label is displayed and visible **and** either an identification
  procedure confirmed it, or it is being handed off by automation with none of `CST`, `NAT`, `NT`, `AMB`, `OLD`, `AM`, `TRK` in the label [CC 5-3-4 a].

**Radar contact lost** [CC 5-3-7]: "Inform an aircraft when radar contact is lost", and say radar contact again when "radar identification is
reestablished". The pilot then reports positions again [CC 5-1-8]. No text says how long after the last return that is.

**What a coasting track may not be used for**
- Separation: "Do not use information in data blocks displaying "CST" or "FRZN" in the application of either radar or non-radar separation" [311B 5-14-7].
- Its Mode C, when the position symbol is more than one history behind the target or there is no target symbol [311B 5-1-6 b].
- A silent handoff: `CST` in the label needs verbal coordination before the receiver accepts [311B 5-4-6 g 3], and it does not
  identify the aircraft for them [CC 5-3-4 a 2].

**After it comes back**: a track started from the coast/suspend list needs its Mode C checked again [311B 5-2-17]. Only this mentions the list.

**ERAM's coast tracks can also be started by the controller** [311B 5-14-8], and tracks can be frozen (`FRZN`).

**Each facility has its own computer and its own track** [311B 5-4-6 g, 5-4-3; the human's question of 2026-12-24]. The receiver of an
automated interfacility handoff acts on "a disparity ... between the position declared by their computer and that declared by your
CARTS/PIDP/STARS system" (`AMB`, `AM`) or "between the position declared by their computer and the actual target position" (`NAT`, `NT`, `TU`).
What passes between facilities is flight data and the handoff: the code sent ahead "will cause auto-acquisition of the aircraft prior to
handoff" (5-2-2 note), so the receiver's own system finds the target with its own radars. A Center does take in more radars than its own
airspace needs, beyond its boundary (secondary sources on ERAM only: up to 64, faa.gov/air_traffic/technology/eram names the sharing without a number).

## Only from the simulator's manual

- Moving on along the last track at the last ground speed; the Coast/Suspend list after 30 s, for 5 min [vNAS STARS].
- A coasting track comes back by itself when its assigned code is squawked [vNAS STARS]. A track that is not on a target is a coast track, and a
  primary target is tied to a flight plan by hand [vNAS ERAM].

## Not found anywhere

- How many missed sweeps start a coast, and how near its predicted place a return must be.
- Whether a real primary-only track takes a return by itself while it coasts.
- How often a real one jumps to another target.

## What our code does differently today

| FAA text | Ours |
|---|---|
| 5-3-7 b: contact is lost when the radar loses it | `radarId lost` comes only when DCS drops the unit (`world-feed/track-events.js`); no radar is asked |
| 5-3-4 a, 5-3-7 a 2: the terminal controller re-identifies | `regained` identifies by itself for every Position and target |
| 5-3-4 a 2: `CST` does not identify at a handoff | `effects/rows-handoff.js` row 16 hands the identification over whatever the radar sees |
| 311B 5-14-7: no separation on `CST` | `alerts/conflict.js` predicts from DCS's own position and does not know a contact is coasting |
| `CST` and dead reckoning | drawn by the client only (`atc-scope.js`, ADR 0088); the server does not know |
