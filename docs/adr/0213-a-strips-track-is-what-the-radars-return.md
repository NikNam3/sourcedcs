# 0213: A strip's track is what the radars return

**Status.** Accepted (2026-12-24, human: "as it works IRL for FAA software"). Amends [0142](0142-a-flight-correlates-on-its-beacon-code-or-a-controllers-binding-never-on-its-callsign.md)
(what a binding follows) and [0088](0088-atc-scopes-draw-in-the-stars-scheme.md) (who works out a coasting label). The FAA text is collected in
`docs/parallel/research/coast-and-primary-tracks.md`.

## Context

A bound strip followed the DCS unit until DCS dropped it, whatever the radars saw. So radar contact was never lost behind a mountain, a target without a code was
never mixed up, and only each client knew that a label was coasting. In the real system the automation has returns, not aircraft: a label can stand on the wrong
target, and putting it right is the controller's duty (JO 7110.65CC 5-3-4 c, 5-3-5).

## Decision

1. **`crc-sync/src/flight-runtime/tracker/` says where a strip's track is**; `world-feed/bindings.js` says who may be bound and writes `bindings.track`, the contact
   of the last return.
2. **The radars are those of the Facility that controls the flight** (human), and while it is handed to another Facility that one's too: each facility has its own
   computer and its own track, and the receiver's has found the target by the handoff (JO 7110.311B 5-4-6 g, 5-2-2 note). They are swept whoever looks through them.
   **Where nobody works at the controlling Facility, or nobody controls the flight, no radar is asked** and the strip follows its aircraft as before (the
   automatic Centers of 0194). Added 2026-12-27 (human): **whoever works the controlling Position sees with the radars of every Facility they work**, so a
   flight they hand from their Center to their own approach does not coast.
3. **The next return.** The contact squawking the flight's own code is always its. Otherwise the nearest one to the predicted place that is no other track's and
   does not squawk another flight's own code; the code last received wins over distance. Two targets without a code that cross can change places.
   An aircraft that changes to 7700 or loses its transponder keeps its strip.
4. **Without a return** the track coasts after two sweeps of the Facility's slowest radar (`CST`): the binding goes, the label moves on along the last course. After
   30 s radar contact is lost (`radarId`, RADAR LOST) and the flight stands in the Coast list; after 5 min it leaves the list. The strip stays.
5. **Back again.** By its code at any time; without one only while it coasts, else the controller identifies it and binds it. A Center has radar contact again at once
   (5-3-3 d); an approach or a tower says so itself with `RC` (5-3-4 a, 5-3-7 a 2).
6. **What `CST` may not do.** It has no contact, so CA and MCI do not know it (311B 5-14-7), and it reports no altitude (5-1-6 b). A handoff accepted meanwhile brings no
   identification: radar contact is lost at the receiver, who identifies the aircraft (5-3-4 a 2; effect row 16).
7. **The wire.** A coasting track is a contact of its own (`cst:<flight>`, key `coast`), sent every second to the ATC scopes with one of its radars; the record carries
   `coast: { state, at, contact }`. The client works out nothing. This needs a new protocol number.
8. **A simulated aircraft's pilot and the automatic controller** read the aircraft itself (`lookups.aircraft`), not the strip's track: a pilot hears without a radar.
9. The numbers are in `config/tracker.json`. The 30 s and 5 min are a simulator's manual's (vNAS STARS); the sweeps and distances are ours, no text gives any.

## Does this duplicate any system?

`coverage.js` knows what each radar saw and when: read, not repeated. The client's own dead reckoning is deleted. `alerts/conflict.js` and `flight/along.js` look
ahead for conflicts and routes and stay. `radarId` had CONTACT_LOST and `regained` already.

## Consequences

- A strip on the wrong aircraft reads that aircraft: its landing or takeoff changes the strip.
- **A landing no radar of the Facility sees is no landing for the strip.** A Center's arrival at a field without a surface radar of that Facility ends RADAR LOST, not LANDED.
- Contact is lost more often, so 10-3-1 b (radar and radio both lost is an emergency) is met more often: a 7600 aircraft that lands out of sight becomes one. The text
  says "unexpected"; the system cannot know that, the controller can.
- A track is not stored. After a restart it is made again from the returns; a flight that was coasting then stays identified until its controller says otherwise.
- Another Facility's scope loses the label too when the controlling Facility's radars lose the aircraft, although its own computer would have a track. One strip has one track here.
- Left out: tracks a controller freezes or starts as coasting (ERAM), and a warning that a track may be on the wrong target: the text names none.
