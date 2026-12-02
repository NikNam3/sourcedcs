# 0174: Departure releases on request, and the hold at the takeoff clearance

**Status.** Accepted (2026-12-02). [FAA-DERIVED], JO 7110.65 ¶4-3-4. Design `docs/wip/DES-RELEASE-2.md` (mockup
`docs/wip/DES-RELEASE-2-mockup.html`), the human's rulings **A a** (a release stays valid until departure gives a void
time) and **B a** ("releases on request" is set per runway), and the condition that a controller who holds the whole
stack makes no extra click. **Supersedes** ADR [0017](0017-release-state-extension-and-standing-releases.md)'s
standing-release envelopes and its `OPERATIONAL_REQUEST` fallback, and ADR [0039](0039-release-model-reachable-and-enforced.md)'s
HELD gate. Everything else in both stands (EDCT and call-for-release windows, the void deadline obligation of ADR 0031).
Server half built on `release2-server` (`docs/wip/RELEASE2-PLAN-S.md`); the client half is its own lane.

## Context

A Strip whose release was not `RELEASED` could not leave CLEARED and waited in HELD. Under ¶4-3-4 b a hold for release
voids the departure clearance, not the push or the taxi. Departure (AP, or CTR for a field that hands straight to the
Center) never held the Strip before takeoff and so could not answer, and the standing-release envelope (`standingReleases`)
was `[]` in every shipped facility file.

## Decision

1. **HELD leaves DEPARTURE**; PUSHBACK is renamed READY. CLEARED → READY checks no release. Every release check runs
   on CLEARED FOR TAKEOFF (from RUNWAY_QUEUE or LUAW): `RELEASE_REQUIRED` ("held for release", "release required",
   "release requested, no answer yet") or `RELEASE_VOID` ("release void, request a new one"). Lining up is free.
2. **The release Position** of a departure is where its Strip goes after DEPARTED: `receiverFor(DEPARTED → AP)` in its
   Facility, else the topology's `departureHandoff` (ADR 0172). Several candidates all see the request; the first
   answer settles it and names who gave it. Never a literal, never the first found.
3. **The per-runway switch**, `<ICAO>/<end>`: `AUTO` (the standing release, the default and the value after a mission
   reset) or `ON_REQ`. Set only by a release Position of that field (`NOT_RELEASE_POSITION`). ON_REQ → AUTO answers
   every open or held request of that end RELEASED, `standing: true`. A runway end that does not resolve takes the
   field's most restrictive switch. `standingReleases` in a facility file stops start-up.
4. **The effective release is derived**, first match: (1) one controller holds the tower Position that would clear the
   flight and a release Position (consolidation counts) → released, `SELF`; (2) departure's answer on the flight data
   (`RELEASED`, `HOLD_FOR_RELEASE`, `RELEASE_TIME`) → `ANSWER`; (3) CD's EDCT or call-for-release → `TIME`; (4) the
   switch. It rides every ground DEPARTURE Strip on the wire as `release`, beside `nla`.
5. **Request and answer.** On an ON_REQ runway the request opens by itself when LC holds the queued or lined-up Strip
   (`auto: true`); LC may ask by hand (REQ REL). It closes when one controller comes to hold both ends, when the flight
   is airborne or gone, and while no release Position is present to answer it. Departure answers RELEASED, REL AT
   hhmm, or HOLD with "expect N min", each with an optional heading, altitude and void time; the answer is written to
   the flight data (`departureRelease`, `releaseTimeUtc`, `voidTimeUtc`, `expectDelayMin`, `releaseAnsweredBy/At`) and
   the heading and altitude to the clearance cells. An answer carries the request's rev: the first wins, a second is
   `STALE_REV`. A HOLD after a release marks the request `revoked`.
6. **Void time is an attribute of the release**: `CLEARANCE_VOID_TIME` leaves `DEPARTURE_RELEASE_STATES`; a snapshot
   carrying it, or HELD, PUSHBACK or a `cd-held` Bay, stops start-up (strict `state/`, ADR 0095). `VOID_TIME_EXPIRED`
   (void + 30 min) applies in any ground state.
7. **The wire.** A sixth synced store (`releases`: `releaseSeq`/`releaseEpoch`, `STORE_SYNC`), the family
   `efsp-release-mutation` (`RequestRelease`, `AnswerRelease`, `SetReleaseMode`; ack `efsp-release-ack`, delta
   `efsp-release-delta` on the `release` slot), the snapshot's `releases` (`airfields` with their switches, release and
   tower Positions; `requests`). WIRE_PROTOCOL stays 10, unreleased since roles slice 4.

## Consequences

- The common cases cost nothing: one controller on the stack, or an AUTO runway, sees no new control.
- Prod `state/` must be checked before the release (`infra/RUNBOOK.md`, "Departure releases (ADR 0174): before the
  deploy").
- Open: whether CD's EDCT and call-for-release windows also apply when rule 1 or 2 settles the release (built: first
  match, as the design orders it).
