# 0175: Filed plans post themselves by adaptation

**Status.** Accepted (2026-12-03). [FAA-DERIVED], AIM 5-1-13, JO 7210.3 ¶8-1-4; adaptation values where the FAA gives
none. Design `docs/wip/DES-V26.md` §3 (piece 1), plan `docs/wip/V26-PLAN-1.md`, the human's rulings 1b (a refile is
one atomic SOT `amend`; `depTime` is real-world UTC), 2a and 2c (codes minted at posting, at random; only IFR posts),
3b (no ATO binding until the tactical side is redone in v4) and the rulings made during the build (below).
**Supersedes** the OPS filed-plan card queue (the `filed-plans` Bay view, `bay/ops-cards.js`,
`GET /api/flight-plan-list`, the `ops-filed` Bay). The callsign lookup for a hand-made Strip
(`GET /api/flight-plan-lookup/:callsign`) stands. Wire protocol 11 (ADR 0103).

## Context

A DD1801 plan filed on the website (SOT `flight-plans.dd1801`, ADR 0169) reached the controllers only as a card in
OPS's filed-plan queue, unfiltered, one field's OPS for every field, and a controller had to make the Strip from it.
The FAA's flight data processing prints the strip at the facility that owns the departure field ahead of the proposed
time, reprints an amended one, and removes a plan that was never activated: "a minimum of 2 hours after the proposed
departure time or EDCT" (AIM 5-1-13), the time being a facility setting (JO 7210.3 ¶8-1-4). Neither JO 7210.3 ¶6-5-3
nor AIM 5-1-6 gives a printing lead: that is adaptation.

## Decision

1. **Who gets a plan.** Each facility file may name `planFields`, the departure fields it receives plans for; absent,
   its own tower field when it has an LC. Exactly one file in the deployment names `"*"`, every field no other file
   names (shipped: the Center). A field named twice, two `"*"`, or fields with no `"*"` stop start-up. `ZZZZ` goes to
   the `"*"` file. At the Facility's own tower field the plan posts as PROPOSED to OPS where the Facility has one, else
   as PENDING_CLEARANCE to CD; any other field is a pickup (DES-V26 §4). **Amended by ADR 0191:** a pickup posts, HELD
   by the file's one AP, else its one CTR; a field no file names goes to the owner of the airspace over it, else the
   `"*"` file; a ship's plan posts nowhere.
   An unstaffed receiver works like any left Position (ADR 0110). Routing names roles, never Position ids (`plan-post/plan-routing.js`).
2. **When.** Only `flightRules` `I`, `Y`, `Z` post; `V` never (lookup data only). `depTime` is real-world Zulu; the
   post window (`planPostLeadMin`, default 45) and the purge (`planPurgeMin`, default 120), both per facility file,
   read the wall clock. The Board shows mission time (ADR 0079): the Strip's P-time is the real P-time shifted by
   mission now minus wall now, recomputed when that offset moves by a minute or more. Only `plan-post/plan-time.js`
   converts. A changed `depTime` re-arms the window and the purge (AIM 5-1-13).
3. **One Strip per plan.** A live Strip with the plan's callsign stops the post (a CD-made Strip wins). The link is
   `flightData.planRef {planId, aircraftId, realDepUtc, stripId, pinned, lastEditWall, rerouted, noted, acked}`, accepted only on
   the system path: a client CreateStrip carrying it is stripped of it. Posting is a system actor in the audit
   (`actorId: 'system'`, reasons `PLAN_POSTED`, `PLAN_AMENDED`, `PLAN_CANCELLED`, `PLAN_PURGED`, `PLAN_RESHIFT`,
   `PLAN_REROUTED`).
4. **Amend and cancel.** The pilot amends on the website (SOT `amend`, same plan id). While the Strip is PROPOSED or
   PENDING_CLEARANCE and not pinned, an amendment updates its filed data. A cancellation drops a PROPOSED or
   PENDING_CLEARANCE Strip, pinned or not. An amendment to a pinned Strip in those states, and any change after them
   (until DEPARTED), overwrites nothing: `strip.planNote` is `CHANGED` or `CANCELLED` and the client shows an amber PLAN CHANGED / PLAN
   CANCELLED mark (tone attn, never red, no control on the face; `panels/efsp/plan-note.js`). A controller's Block
   edit clears the note and acknowledges that version of the plan (I2 below). A posted Strip's detail (Block 6's hover, the expanded view) shows the filed real time,
   `FILED 1930Z REAL`, beside the mission P-time.
5. **Pinned.** A controller's edit of Block 1, 3, 3A, 3B, a filed field or the P-time pins the Strip: its plan no
   longer reshifts or overwrites it.
6. **Purge.** A posted Strip still PROPOSED or PENDING_CLEARANCE `planPurgeMin` after its P-time (or EDCT) is removed
   and audited, but not within 5 min of a controller's last edit of it (`EDIT_GRACE_MS`); a hand-made Strip is never
   purged. **A pinned plan's purge keys on the Strip's shown P-time** (the
   controller may have moved it), converted back to real time, not on the plan's.
7. **Beacon codes.** Minted at posting, drawn **at random** over the US-assignable discrete codes, never a US special
   code (`us-special-codes.js`) and never the synthetic block. A released code is held **60 min** before it is drawn
   again while any other code is free (the aircraft may still squawk it). A code a controller types that another
   flight holds is refused (`CODE_IN_USE`), except the **shared codes**: every non-discrete `xx00` code and 1200,
   1202, 1255, 1277, 4000. Clearing Block 5 on an IFR Strip is NEW CODE (a fresh random draw); **NewCode is refused on
   a VFR Strip**, whose code comes and goes with flight following (ADR 0146). Built for the state model on 2026-12-27: `FF` draws one,
   `X FF` gives it back, and a flight without one gets it with its first IFR clearance.
8. **Re-route.** A plan whose field now routes to another Facility, while its Strip is PROPOSED or PENDING_CLEARANCE
   and not pinned, is a **cancel and post pair**: the old Strip is dropped with reason `PLAN_REROUTED` (which stamps
   `planRef.rerouted`) and the plan posts at the new Facility, both in one decision. A post the new Facility would
   refuse keeps the Strip where it is, with the CHANGED note. A re-route to no receiver moves nothing: the Strip stays
   and is amended as in 4. **Amended by ADR 0191 §5:** a re-route to a pickup moves like any other, judged by the
   target (not the holder or the Center covering an empty approach).
9. **What counts as posted.** Every planRef'd Strip of the current mission session, DROPPED included, **except a
   re-route's drop**: a cancelled or purged plan never posts again in that session. **The mission reset** (ADR 0108)
   unlinks the old session's dropped Strips (`planRef.stripId` null), so a plan whose window is still open posts again
   on the new Board.
10. **No ATO binding.** A posted Strip is not matched to an ATO line; the tactical side is redone in v4.

Rulings of the final review (2026-12-03):

- **I2, acknowledgement.** The Block edit that clears a PLAN CHANGED / CANCELLED note acknowledges the plan as it
  stands (`planRef.acked`, from the version the note was raised for, `planRef.noted`: `{realDepUtc, aircraftId,
  amendedAt, gone}`); the note comes back only for a plan that differs from it (`plan-post/plan-version.js`).
- **I3, the WALL clock.** On a `WALL` mission clock no purge reads a mission time (a pinned plan's shown P-time, an
  EDCT, a controller's edit of the Strip); a purge keyed on `planRef.realDepUtc` alone, real UTC, still runs.
- **I5a, dating.** A plan without DOF is dated at the next occurrence of its `depTime` at or after its filing (or
  amend) time less 30 min; a plan whose time has passed is logged once and never posts, and the website warns first.
- **I6, hand-made drops.** A hand-made DEPARTURE with the plan's callsign, made at a Facility in the current session
  after the plan's filing (or amend), consumes the plan there even once DROPPED: no post.

## Consequences

- Facility files gain `planFields`, `planPostLeadMin` and `planPurgeMin`; `state/` copies are strict (ADR 0095). A
  copy with a `filed-plans` Bay or the `ops-filed` Bay, or one that breaks the `"*"` coverage, stops start-up:
  `infra/RUNBOOK.md`, "Filed plans post by adaptation".
- Pickups post since ADR 0191 (plan 1b, v2.6.0).
- Code: `crc-sync/src/efsp/plan-post/` (`plan-time.js`, `plan-routing.js`, `plan-fields.js`, `plan-inputs.js`,
  `plan-decide.js`, `plan-post-rule.js`, `plan-version.js`, `plan-apply.js`, `plan-poster.js`, `plan-wiring.js`), `board/plan-system.js`,
  `plan-ref.js`, `code-allocator.js`, `us-special-codes.js`, `board/ops/new-code.js`; client `panels/efsp/plan-note.js`.
- A tower-field plan filed after its window opened posts at the next tick. Plans already on the Board from the card queue era
  are not linked and are never purged.
