# DES-RELEASE-2: departure releases on request, and the hold at the takeoff clearance

Design, 2026-12-02. To build **after roles slice 4** (the topology on the wire: `departureHandoff`, `receiverFor`,
client mirrors by role). Mockup: `docs/wip/DES-RELEASE-2-mockup.html` (five scenes). The human's rulings: **A a**, a
release stays valid until departure gives a void time; **B a**, "releases on request" is set per runway. The human's
condition: a controller who holds the whole stack makes no extra click.

Not to be confused with `docs/wip/DES-RELEASE.md` (control release on HANDOFF, ADR 0101/0122).

## 1. Why

- **The hold sits in the wrong place.** Today a Strip whose `assigned.departureRelease` is not `RELEASED` cannot leave
  CLEARED (`departure.js` "a hold is in force") and waits in HELD. Under JO 7110.65 ¶4-3-4 b, hold for release means
  the *departure clearance* is not valid until released: the aircraft still pushes and taxis. A Strip stuck at the
  gate is wrong.
- **Nobody can ask.** Departure (AP, or CTR for a field that hands straight to the Center) never holds the Strip
  before takeoff, so it cannot set a hold on it. ADR 0017's answer, "file OPERATIONAL_REQUEST" when outside a standing
  release envelope, is a free-text coordination with no answer on the Strip, and `standingReleases` is `[]` in every
  shipped facility file.
- **Clicks.** The common cases (one controller holding the stack, or a standing release) must cost nothing.

## 2. The FAA model (¶4-3-4, read from the order)

| ¶ | What it says | Here |
|---|---|---|
| a | Release as soon as conditions allow: "(ACID) RELEASED". | Departure's one-tap answer. |
| b | Hold for release: the clearance is not valid until released; give the expected delay. | HOLD with "expect N min". Blocks the takeoff clearance only. |
| c | Release time: the earliest time to depart; "if not off by (time)" may follow. | REL AT, a "not before" with no upper bound (as ADR 0039), plus an optional void time. |
| d | EDCT: plan ground movement for −5/+5 min; one taxiing to meet it "must be released". | CD's time, unchanged; checked at takeoff, not at pushback. |
| e | Call for release: airborne −2/+1 min around the assigned time. | CD's time, unchanged; checked at takeoff. |
| h | Void times; intentions within 30 min of a passed void. | Departure's VOID IF NOT OFF BY; the 30-min obligation stays (ADR 0031). |

Who requests and when is the letter of agreement's, not the order's. The squadron's LOA becomes the per-runway switch:
**AUTO** is the standing release ("departures released automatically"), **ON REQ** is "releases required".

## 3. Decisions

### 3.1 Who releases (the release Position)
The release Position for a departure is **the Position its Strip goes to after DEPARTED**: `receiverFor(DEPARTED →
ROLES.AP)` inside the Facility, or the cross-Facility `departureHandoff` (slice 4). It is never a literal and never
"the first found". When `departureHandoff` lists several Positions, the request shows on **every** candidate, the first
answer settles it for all, and the answer names who gave it. The DEPARTED handoff picker stays separate.

### 3.2 The per-runway switch (B a)
- One value per runway end of the tower's `runwayStatus`, keyed `<ICAO>/<end>` (`LTAG/23`): `AUTO` or `ON_REQ`.
- **Default `AUTO` for every runway**, and back to `AUTO` at a mission reset (ADR 0108). A Facility file adds no key.
- Only a release Position for that airfield sets it. A change shows once, grey, to the airfield's tower and CD
  ("RWY 23 releases on request").
- **ON_REQ → AUTO** releases every open request for that runway at once (audited as a standing release).
- **AUTO → ON_REQ** applies to flights not yet cleared for takeoff; nothing already airborne changes.

### 3.3 The effective release is derived, never stamped
The takeoff gate reads, in order:
1. the controller who would clear the flight for takeoff also holds the release Position (`heldByController`,
   `self-held.js`, which counts consolidation and hand-back) → **released**;
2. a departure answer on the flight data (§3.4) → that answer;
3. CD's own time on the flight data (EDCT, CALL_FOR_RELEASE) → its window;
4. the runway's switch: `AUTO` → released; `ON_REQ` → hold for release, "release required".

Derived like ADR 0017's envelope, so a hat move, a switch change or a runway change is never stale. CD's face shows the
effective value through `14A` (when set and not RELEASED, as the face does now), so CD reads "hold for release" into
the clearance with no click.

### 3.4 Request and answer
- **The request goes by itself** when the Strip enters RUNWAY_QUEUE (LC takes it) on an `ON_REQ` runway, unless 3.3
  rule 1 or 2 already releases it. **REQ REL** on LC's Strip is shown only to ask again (after a void or a withdrawn
  release) or to ask early; it is hidden whenever the flight is released.
- Departure answers on the card (mockup scenes 2–4): **RELEASED**, **REL AT hhmm**, **HOLD, expect N min**; each with
  optional HDG, ALT (pre-filled from the stereo route's altitude) and VOID IF NOT OFF BY. One tap for the usual case.
- The answer writes the flight data: `assigned.departureRelease`, `releaseTimeUtc`, `voidTimeUtc`, the assigned heading
  and altitude (the existing Blocks, so the tower's Strip shows them with no new field), and `expectDelayMin` (new).
- A HOLD keeps the card open, grey; departure releases later with one tap.
- Departure may change an answer (tap the line under "Released, not yet airborne"). A change that blocks a flight that
  was released turns LC's RELEASE field amber until the release returns or the flight leaves.

### 3.5 Void times (A a)
- A release with no void time stays valid until the flight is airborne. Nothing expires it.
- **Void time is an attribute of RELEASED and RELEASE_TIME**, no longer a state of its own: `CLEARANCE_VOID_TIME`
  leaves `DEPARTURE_RELEASE_STATES`.
- At the void time with the flight still on the ground: CTO is refused "release void, request a new one", departure's
  line and LC's RELEASE field turn amber, REQ REL returns. `VOID_TIME_EXPIRED` (void + 30 min) stays and applies in any
  ground state.

### 3.6 The gate moves to the takeoff clearance
- **CLEARED → PUSHBACK no longer checks the release, and HELD leaves DEPARTURE** (the human, 2026-12-02: a hand-set
  gate hold would be a click that gates nothing). A Strip not yet pushed already sits at CLEARED, and an EDCT or
  call-for-release time shows in its field, so GC plans ground movement (¶4-3-4 d) from what is there. Every reader of
  `'HELD'` follows: `departure.js` (states, owners, `transfersTo`, `groundStates`), `surveillance-hints.js`,
  `alert-scramble.js`, `correlation-reconciler.js`, `forwarding-obligations.js` (`HELD_INDEX`), the client mirrors,
  the walk and the freeze goldens (re-recorded separately).
- **Every release check runs on CLEARED FOR TAKEOFF** (LUAW is free: lining up while waiting for a release is
  normal), in the order of the current HELD case: release time, the EDCT and call-for-release windows, void.
- **CTO from RUNWAY_QUEUE as well as from LUAW** (the human's two blue buttons side by side).
- The `standingReleases` envelopes and the "file OPERATIONAL_REQUEST" fallback go (ADR 0017 superseded on that point):
  the switch is the standing release.

### 3.7 Whole stack, no useless clicks (the human's condition)
| Who holds what | What the controllers see and do |
|---|---|
| One controller holds CD…LC and the release Position (directly or by consolidation) | Nothing new: no switch row for that airfield, no request, no card, RELEASE hidden. CTO is one click as today. |
| Tower split from departure, runway AUTO (the default) | Nothing new on either side. |
| Tower split, runway ON REQ | LC: no click (the request goes by itself). Departure: one tap. |
| A hat moves during an open request so requester and release Position become one controller | The card disappears, the flight is released (3.3 rule 1). No click. |
| The stack splits again (a new LC signs on) | Flights not yet cleared for takeoff follow the switch again; on ON REQ their request goes by itself. |
| The departure controller works two airfields | One switch row per airfield; a row shows only while some tower Position of that airfield is held by another controller. |

## 4. Module layout (one job per file)

crc-sync, `src/efsp/release/` (new):
- `release-store.js`: the synced store (`stores.js`, `STORE_SYNC`): open requests keyed by flight data id (a
  snapshot of ACID, type, runway, stereo and filed altitude taken at the request, so the card needs no cross-Facility
  read of the flight data) and the runway switches. Persisted; cleared at a mission reset.
- `release-position.js`: who releases a Strip (3.1), and whether one controller holds both ends (`self-held.js`).
- `release-gate.js`: pure, 3.3 and the takeoff checks of 3.6 (the windowed table moves here from `departure.js`).
- `ops/request-release.js`, `ops/answer-release.js`, `ops/set-release-mode.js`: one op each.
- `release-auto-request.js`: the post-change hook that requests on RUNWAY_QUEUE entry and closes requests that
  3.3 rule 1 or 2 settles.
- `wire/families/release.js`; new refusal codes in `refusal-codes.js` (`RELEASE_REQUIRED`, `RELEASE_VOID`,
  `NOT_RELEASE_POSITION`). `npm run wire:record`.
- Changed: `authority/strip-types/departure.js` (CLEARED/HELD gates out, CTO checks in, RUNWAY_QUEUE → DEPARTED),
  `flight-data-store.js` (the states, `expectDelayMin`, void as attribute), `forwarding-obligations.js` (void in any
  ground state), `release-envelope.js` removed with `standingReleases` in `facility-rules.js`, `required-rules.js` and
  the four facility files.

crc-desktop, `panels/efsp/release/` (new):
- `release-store-client.js`: the store mirror.
- `release-modes-view.js`: the per-airfield switch row (scene 1).
- `release-card.js`: one request card and its answer (scenes 2, 4).
- `release-lines.js`: "Released, not yet airborne" (scene 3).
- Changed: the departure Bay view (mounts the three), `strip-view.js` and `efsp-nla.js` (REQ REL, LUAW and CTO side
  by side), `strip-fields.js` (`14A` text: `RELL 1432`, `HOLD +10`, `REL 1440`, amber rules).

## 5. Stored state and release
- `CLEARANCE_VOID_TIME` leaves the set and HELD leaves DEPARTURE: a Board snapshot holding either needs a look at
  prod's `state/` before the push (read only, `ssh sdcs-prod`); agree the fix with the human first (no migration).
- Wire change: one crc-desktop release with the crc-sync push (deploy gate, `infra/RUNBOOK.md`). It can ride on the
  roles redo's release if ready by then.
- New ADR **0174** (`docs/adr/0174-departure-releases-on-request.md`) superseding ADR 0017's envelope and fallback and ADR 0039's HELD gate, and removing HELD from DEPARTURE.

## 6. Tests
- Property: over generated holdings (DES-ROLES §7's generator) no departure ever needs a click from a controller who
  holds both the tower and the release Position; every open request has a staffed release Position and a requester
  held by another controller.
- The 3.7 table, one server test per row; the 3.3 order; ON_REQ ↔ AUTO with open requests; a void passing on the
  ground and in LUAW; two `departureHandoff` candidates, first answer wins.
- Walk (`npm run walk`): the release ops and the switch added to the departure walk.
- Freeze: the release ops in `hub-op-matrix/`; re-record separately.
- e2e: LC/AP split on ON REQ (auto request, RELEASED, CTO); one controller with the whole stack on ON REQ (no request,
  CTO at once); the mockup's scenes as screenshots.
- `soak:selfcheck` (new store and ops).

## 7. Sizing
Two lanes after roles slice 4, server first: server ≈ 1.5 (store, ops, gate move, wire, walk/freeze), client ≈ 1
(views, Strip buttons, `14A` text). File-disjoint, so the client lane may start on the server's wire shape once the
server lane has recorded it.

## 8. Settled by the human (2026-12-02)
1. HELD leaves DEPARTURE (3.6); no hand-set gate hold.
2. `14A` comes off AP's and CTR's departure faces (supersedes ruling UI-A U5 there): the release lives on the cards,
   and the Strip reaches them airborne. Client lane: `strip-fields.js` and the U5 test.
