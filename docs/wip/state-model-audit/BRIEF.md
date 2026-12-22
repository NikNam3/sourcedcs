# Brief: state-model rework, recap audit (2026-12-05)

You are one of four read-only auditors. Write nothing in any repo. Write your findings to the file named in your
task, then return a short summary (at most ~600 words) with the most important points first.

## The project

SOURCE DCS: a virtual squadron's ATC/GCI tools for DCS. crc-sync (server, Node) and crc-desktop (Electron client)
carry the EFSP (electronic flight strips). Read `/home/nklx/dev/personal/sourcedcs/CLAUDE.md` for the map.
Work in the worktree `/home/nklx/dev/personal/sourcedcs-v26-p1` (branch v26-p1; it is the newest code).
Background you should read first:
- `docs/wip/STATE-MODEL-HANDOFF.md` (why the rework; what is wrong today)
- `docs/wip/STATE-MODEL-SURVEY.md` (what a Strip's `state` carries today, file:line)
- `docs/wip/STATE-MODEL-RESEARCH.md` (the FAA-based facts, uncommitted file)
- `docs/efsp-briefing.md`, `docs/glossary.md` (pre-rename words)

## The goals the human set

1. Adherence to the FAA orders (JO 7110.65, AIM, Pilot/Controller Glossary; 7210.3 where facility rules matter).
   The FAA model always; the squadron is US-style.
2. N Facilities, expandable: nothing fixes a count, a default Facility, a literal Position id or a single field.
3. Self-contained state-machine code: each fact a small machine in its own module, no I/O, no UI.
4. UI and Strip separated in code: rendering never decides a rule; rules never live in the client only.
5. Everything that is bad today fixed afterwards. Simpler code that is easier to keep an overview of.
   Expect a lot of code cutting and little new code: at heart the machines are simple.

## The design so far (ATC only; Carrier and Tactical come later)

**A strip is a set of facts, each a small state machine.** The facts:
flight rules (IFR/VFR) · plan and route (one ROUTE block: cleared route + current instruction; DCT to a fix on the
route trims the route) · clearance and release (CAF, AMD, HFR, REL, void time) · vertical (ALT, block, OTP) ·
lateral instruction (HDG, DCT, HOLD) · surface/air (parked, taxi, runway, airborne, landed) · pattern and approach
(pattern, approach clearance, PAR calls, missed) · radar identification (who has it; handoff offer/accept) ·
frequency (whose frequency the pilot is on; check-in) · control (who may give instructions; ADR 0122: control never
before check-in, then at once if released, else inside the receiver's airspace) · VFR service (flight following,
radar service terminated) · separation (ATC, MARSA, VFR see-and-avoid) · emergency · pending transitions.

**Pending transitions** replace the next-action (NLA) button: a transition someone else proposed (a pilot via a
source the system can see, another controller, an event like holding short) that only this position may make. The
request names its target, so grant = one key or click, refuse = UN. Handoff, release request, point-out, strip
request and pilot requests are one mechanism. No extra tables; the machines answer.

**Release:** the departure radar function owns releases (the human said "DEP"; a standing ruling says there is no DEP
role and the approach control position covers departure, so: whichever Position has that function). One switch:
automatic release (default) or releases required. Automatic: CAF = cleared and released. Required: CAF = HFR plus a
release request on the radar position's strip; it answers REL or a void time. A hold the tower put on itself, the
tower may lift; a hold from the radar side only the radar side lifts. Who holds it is remembered.

**Entries:** typed FAA codes on one command line, the strip fields and the scope data block share one grammar; only
valid entries offered; Esc / outside click / commit closes every popup. Strips (not text lines): fixed tab, fields
reflow to the panel width, route on its own line. Strips never move under the pointer.

**Alerts** each read one or two facts and compare them with the world (track, clock, staffing): conformance,
conflict alert/MCI, airspace entry, void passed on the ground, NOT CHECKED IN, CONTROL UNCOVERED, LUAW while GC+LC
combined, STALE, time chains. Idea: an alert lands on the field of the fact it checks.

**Not facts of one strip:** MARSA and formations (relations between flights, feeding the separation fact); the
controller's own marks (highlight colours, remarks, manual order); undo of the last entry, struck-through history,
audit; hat offers, receiver pick, self-coordination, read scope (positions and staffing).

**Keep/drop decided:**
- Keep: undo, history, remarks, manual order, strip colours, handoff/check-in/control, point-out, receiver pick, hat
  offers, self-coordination, read scope, flight following/RST/VFR handoff/change of flight rules, MARSA, formation
  split/join, conformance, conflict alert, airspace-entry alert, AIRBORNE? hint, STALE, takeoff time, airspace entry
  approval and transits, bookings, departure release with void time, runway status, ATIS code, plan posting, beacon
  codes, correlation, scope assignment, return to field/divert (become a destination change in the route), pattern,
  PAR calls, SFA, audit/archive/mission reset/metrics, LUAW warning, time chains, stereo routes, the forwarding
  warnings (shown smarter later).
- Drop: annotation-block zoo (state ones become facts, rest into remarks), paper gestures except colours, TRAFFIC as
  its own coordination kind, AIT, forwarding obligations that a shared system makes moot (advance forwarding, ETA
  revision, amendment inside 30 min, data-only verification), EDCT and call-for-release window, track degradation
  flag 5A, NLA and its inhibit clock, dot commands (replaced by the command line).

## What to report (use these headings in your file)

- **MISSING**: something the FAA text or today's code needs that the design above does not cover. Cite (paragraph or
  file:line).
- **CONFLICT**: where the design disagrees with the FAA text or with a standing ruling. Cite both.
- **BROKEN TODAY**: a known problem; say whether the design fixes it, and if not, what would.
- **CUT**: code or concepts that go away under the design (rough size in lines/files).
- **GOAL RISK**: anything that would break goals 2–4 (fixed counts, defaults, rules in UI, I/O in machines).
Be concrete and short. Mark guesses as guesses. Do not propose UI pixels; the mockup is concept only.
