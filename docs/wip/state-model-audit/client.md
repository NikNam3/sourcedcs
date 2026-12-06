# Client audit: crc-desktop ATC Strip (recap, 2026-12-05)

Worktree `/home/nklx/dev/personal/sourcedcs-v26-p1` (branch v26-p1). Paths are relative to
`crc-desktop/app/public/js/` unless they start with `crc-sync/` or `tests/` (= `crc-desktop/tests/`).
Carrier, tactical (MISSION, TOFI, AIC/JTAC) and PAR panels are left out except where ATC Strips share their code.
Line counts are `wc -l`. "Guess" marks a judgement I did not verify by running anything.

## Headline

1. **The client decides rules in ~25 places**, mostly hand copies of server tables held by parity tests (list under
   GOAL RISK). At least six are client-only: no server twin, or no parity test.
2. **The ⋯ menu (`panels/efsp/strip-menu.js`, 441 lines) is a second rule engine.** It works out each item's
   availability from Strip fields and roles, writes its own refusal sentences ("not from HANDED OFF", "resolve the TOFI
   exchange first"), and has a separate gate per strip type. Under "only valid entries offered" it goes, or it becomes a
   renderer of server offers.
3. **There are at least 7 handoff-shaped controls, each built separately:** the NLA transfer, the NLA cross-Facility
   handoff, Coordinate → HANDOFF, the ADR 0122 steps, the VFR handoff, the SFA "Hand off to PAR" and hand-back. The
   design's one pending-transition mechanism replaces all of them. This is the biggest single simplification on the
   client.
4. **A hidden decision the design forces: where is "valid" computed for the command line?** ARCH-D7 (a standing rule,
   `altimetry.js:5-6`, `panels/efsp/airspace-validate.js:6`) says "hand copies with a parity test, no shared package".
   Goals 3 and 4 plus "only valid entries offered" need one of two things: (a) the server sends offered entries and
   pending transitions per Strip per Position, or (b) the machines ship as one shared module used by both sides. If
   neither happens, every fact machine gets a client hand copy, and today's parity-test pile comes back.
5. **CUT:** about 2,350 production lines, plus about 1,800 lines of parity and rule tests. A further ~600 can go if the
   server describes the fields (the Block Map copy and its parity test).

## INVENTORY

Fact names use the brief's abbreviations: rules (flight rules), plan/route, clr/rel (clearance and release), vert,
lat, surf/air (surface/air), pattern, radar-ID, freq, control, VFR-svc (VFR service), sep (separation), emergency,
pending. "marks" = the controller's own marks; "rel." = a relation between flights; "UI" = pure presentation.

### Strip face: tab, buttons, reason lines

| Feature | Where | Fact | Keep/drop/missing |
|---|---|---|---|
| Tab "TYPE · STATE" (IN PATTERN wording) | `strip-view.js:107-120`, `pattern-rules.js:21-27` | surf/air + pattern (shown as facts, not one state) | KEEP, reworded per fact |
| "from X" arrival mark (amber, 30 s) | `efsp-arrivals.js`, `strip-view.js:113` | pending (a transition just completed) | MISSING from the list (small; keep) |
| NLA button + inhibit reason line | `strip-view.js:52-105`, `efsp-nla.js:21-139`, `bay/nla-button.js`, `bay/nla-press.js` | pending | DROP (NLA) |
| NLA receiver pick (`transferChoices`) | `bay/nla-press.js`, `bay/popovers/receiver-pick.js` | pending | KEEP as receiver pick |
| LUAW + CTO split button | `strip-view.js:86-95`, `release/release-takeoff.js:19-57` | surf/air + clr/rel | KEEP the function, DROP the special case |
| REQ REL button (LC, RUNWAY_QUEUE/LUAW) | `release/release-takeoff.js:25-30,60-70` | clr/rel (release request) | KEEP; rule moves to the server |
| Takeoff-refused reason | `strip-view.js:166-172` | clr/rel | KEEP |
| TOFI Exit as the primary button | `strip-view.js:54-64`, `efsp-nla.js:301-313` | tactical | out of scope |
| PAR calls beside the NLA (Begin descent, Cleared to land) | `bay-views.js` `parCallButtons`, `strip-menu.js:313-330` | pattern/approach (PAR calls) | KEEP |
| "Hand off to PAR" (SFA, rotating frequency) | `sfa-state.js:81-102`, `bay-views.js` | radar-ID + pending | KEEP as one pending-transition kind |
| Exchange rows: HANDOFF/PO/OPREQ with Accept/Reject/Stand by | `strip-exchanges.js:40-117` | radar-ID + pending | KEEP (handoff, point-out); OPREQ see MISSING |
| ADR 0122 chips: COMMS:, CTRL:, RELEASED / NOT RELEASED, RELEASE REQUESTED/REFUSED, MOVED BY THE SYSTEM | `control-release-rules.js:61-97` | freq + control | KEEP as fact display |
| ADR 0122 steps: Checked in, Request release…, Release, Unable | `control-release-rules.js:104-131`, `bay/popovers/control-release.js` | freq (check-in) + control | KEEP; becomes pending transitions |
| MARSA exchange row, void and armed reason lines | `strip-exchanges.js:209-250`, `strip-view.js:181-187` | sep (rel.) | KEEP |
| Track exchange row (bind ask) | `strip-exchanges.js:252` | correlation | KEEP |

### Indicators and alert chips (`strip-alerts.js`, `strip-indicators.js`)

| Feature | Where | Fact | Keep/drop/missing |
|---|---|---|---|
| CA / MCI chip (suppressed shown grey) | `strip-alerts.js:36-48` | sep vs world | KEEP |
| Conformance: HDG, ALT wrong way, BUST, GP, refuelling block | `strip-alerts.js:50-75` | lat/vert vs track | KEEP |
| TOFI regime alerts (OUTSIDE AIRSPACE / ENTRY UNKNOWN) | `strip-alerts.js:77-86` | tactical sep | out of scope |
| Airspace-entry alert | `strip-alerts.js:88-92` | airspace approval vs track | KEEP |
| RWY chip, GEAR (hook vs arresting gear) | `runway-status-rules.js:171-300` | surf/air vs runway status | KEEP RWY; GEAR **MISSING** from the list |
| HUNG ordnance | `ordnance-advisory.js` | military field | **MISSING** from the list |
| SCRAMBLE chip and board line | `scramble.js` | 14E alert status | **MISSING** from the list |
| PLAN CHANGED / CANCELLED | `plan-note.js:25` | plan/route | KEEP (plan posting) |
| ATO Mode 3 conflict, AR join badge | `ato-strip.js:63-143` | ATO import, rel. | **MISSING** from the list |
| TRK correlation badge | `strip-indicators.js:36-44` | correlation | KEEP |
| AIRBORNE? ▸ hint (click = SetState) | `strip-indicators.js:77-108` | surf/air vs track | KEEP |
| STALE (surveillance) | `strip-indicators.js:81-86` | surf/air vs track | KEEP |
| Board stale (heartbeat) | `efsp-nla.js:291-296` | UI | KEEP |
| MARSA badge | `marsa-badge.js` | sep (rel.) | KEEP |
| TOFI badge | `strip-indicators.js:54-59` | tactical | out of scope |
| Airspace badge (name, MHz, block; amber = not activated) | `strip-indicators.js:60-71` | airspace approval | KEEP |
| Transit badge | `transit-rules.js:40-68` | airspace approval | KEEP |
| Obligation timer (NOT CHECKED IN, NO CONTROL HOLDER, CONTROL MOVED, IN AIRSPACE · NOT CHECKED IN) | `strip-indicators.js:72-79`, `control-release-rules.js:11-16` | freq/control vs staffing | KEEP (the design's NOT CHECKED IN, CONTROL UNCOVERED) |
| Other forwarding-obligation types (generic label) | `strip-indicators.js:76` | forwarding | DROP the moot ones |
| "+N" siblings (the flight's Strips at other Facilities) | `strip-indicators.js:115-121` | rel. / N Facilities | **MISSING** from the list (keep) |
| Edge tip (MARSA, contact lost, alert edge) | `strip-edge.js` | UI | KEEP |
| LUAW-while-combined line, hat rows | `combination-rules.js:55-147`, `panel/combination.js` | staffing | KEEP |

### Fields (Block Maps `strip-template.js`, faces `strip-fields.js`, editing `bay/block-edit.js`)

| Feature | Where | Fact | Keep/drop/missing |
|---|---|---|---|
| ACID 1, TYPE 3 (`[n/]TYPE[/WAKE][/SFX]`), ACFT/WAKE/TAIL/UNIT/HOME 3A-3E | `strip-template.js:38-46,518-547` | identity (data, no machine) | KEEP; identity is not named as a fact (fine: it is data) |
| BEACON 5, NEW CODE by clearing | `strip-template.js:59`, `:859-865` | beacon codes | KEEP |
| DEGR 5A | `strip-template.js:64`, `strip-fields.js:212`, `bay/popovers/coordination.js:157-166`, `bay/popovers/tofi.js:140-148` | — | DROP (5A) |
| HOOK 3F (toggle), ORDNANCE 3G (enum) | `strip-template.js:56-57,671-689` | military | **MISSING** from the list |
| REV 2, CID 4, RMV 4A, DATALINK 4B | `strip-template.js:39,58-60` | system | not covered (data); RMV/DATALINK guess: drop |
| PROP DEP 6 / ETA, MVMT 16, TAXI 17, TAKEOFF 18; time chains, source on hover | `strip-template.js:65,108-111,1041-1135`, `time-chains.js` | times | KEEP (takeoff time, time chains) |
| CRUS ALT 7 (filed), DEP 8, RWY 8A, DEST 8B | `strip-template.js:66-69` | plan/route | KEEP |
| RTE 9, FULL RTE 9D | `strip-template.js:70,74` | plan/route (one ROUTE block) | KEEP, merged |
| STEREO 9F (picker) | `strip-template.js:77-87,691-720` | plan/route | KEEP (stereo routes) |
| MTR 9G/9H (6 fields), MTR lost-comms advisory | `strip-template.js:91-96`, `mtr-advisory.js`, `mtr-route-note.js` | plan/route (military) | **MISSING** from the list |
| RMKS 9E (remarks popover) | `strip-template.js:75,391-435`, `bay/popovers/remarks.js`, `strip-remarks.js` | marks | KEEP |
| ATIS 10 | `strip-template.js:97` | ATIS code | KEEP |
| RLS TIME 14, RELEASE 14A (stamp text), VOID 14D | `strip-template.js:99-104,821`, `release/release-text.js` | clr/rel | KEEP |
| EDCT 14B, CFR 14C (+ EDCT/CFR stamp texts) | `strip-template.js:105-106`, `release/release-text.js:36-37` | — | DROP |
| ALERT 14E | `strip-template.js:107` | military (scramble) | **MISSING** from the list |
| HDG 20 / 9A-VECTOR, ALT 21 / 7 / 7A, SPEED 9A-SPEED (clearance kind, MARSA interlock) | `strip-template.js:126-128` | lat / vert | KEEP |
| ⌿ confirm vacated (ALT) | `strip-template.js:511`, `bay/block-edit.js:207-230` | vert (altitude left/reported) | KEEP inside the vertical fact |
| Annotation zoo: VOICE 2A, FAC A/B/C 9A-9C, APREQ 11, GATE 19, FAC RMKS 23, MIT RMKS 24, TAXI RTE 9A-TAXI, MIN FUEL/DEST/PT OUT 9A-*, SCRATCH1/2 (ARR/OVF 20/21) | the Block Maps; `bay/strip-expanded.js:135-190` history | — | DROP into remarks. APREQ and MIN FUEL see MISSING |
| P/S 9J-ENTRY, OPT 9J-OPTION (click cycles) | `strip-template.js:80-81,749-770` | pattern | KEEP |
| FREQ 22 | `strip-template.js:133` | freq (assigned) | KEEP |
| ARSPC 24A, KEEP IFR, RADAR RSVC, SEP REG | `strip-template.js:150-156` | tactical sep, on CTR's ATC Strips | SREG maps to sep; 24A/IFR/RSVC **MISSING** a home |
| STATE 25, NLA 26 Blocks | `strip-template.js:157-158` | — | DROP (state goes; NLA goes) |
| Per-role face layouts, row starts, "when set" fields | `strip-fields.js:96-325` (`COMPACT_BLOCKS_BY_ROLE`) | UI | KEEP as presentation; see GOAL RISK (goal 2) |
| Edit kinds: free text, enum `<select>`, boolean toggle, cycle cell, TYPE redirect, placeholders | `bay/block-edit.js` (553), `strip-template.js:665-865` | entries | REPLACED by the one command-line grammar |
| Superseded values struck beside the label, full chain in ▼ | `bay/strip-expanded.js:135-190` | history | KEEP |
| Expanded view ▼ | `bay/strip-expanded.js:193-338` | UI | KEEP |

### ⋯ menu (`strip-menu.js:52-353`)

| Item | Where | Fact | Keep/drop/missing |
|---|---|---|---|
| Hand back to TAC_C2 | `:61-70` | tactical | out of scope |
| Cancel proposal / End coordination | `:73-79` | pending (withdraw) | KEEP; withdrawal **MISSING** from the design |
| Handoff steps (copied from the row) | `:81-85` | freq/control | KEEP as pending |
| Coordinate… (HANDOFF, POINT_OUT, TRAFFIC, OPREQ, AIT) | `:86-97`, `bay/popovers/coordination.js` | radar-ID / pending | KEEP HO+PO; DROP TRAFFIC, AIT; OPREQ MISSING |
| TOFI… / TOFI Exit… | `:98-122` | tactical | out of scope |
| Airspace… / Entry block… / Leave airspace (owner or using agency) | `:124-160`, `bay/popovers/airspace-entry.js`, `entry-block.js` | airspace approval | KEEP |
| Transit request / cancel / complete / acknowledge decline | `:162-192`, `transit-rules.js`, `transit-actions.js` | airspace transits | KEEP |
| MARSA… (declare, rendezvous, end, void) | `:195-199`, `bay/popovers/marsa.js` | sep (rel.) | KEEP |
| Split… / Join formation… | `:201-217`, `formation-rules.js`, `bay/popovers/formation.js` | rel. | KEEP |
| Show on map | `:223-228` | UI | KEEP |
| Bind… / Unbind | `:229-239`, `bay/popovers/bind.js` | correlation | KEEP |
| VFR: Hand off → X, Recall, Assign code, Cancel flight following, IFR → type | `:242-270`, `flight-following.js` | VFR-svc / rules / radar-ID | KEEP |
| IFR cancelled → VFR | `:271-279` | rules | KEEP |
| Radar service terminated | `:282-291` | VFR-svc | KEEP |
| Convert to Arrival → (two presses) | `:292-310`, `bay/popovers/airspace-entry.js:24-29` | plan/route (destination change) | KEEP as a route change |
| Closed traffic / Leave pattern | `:313-319`, `pattern-rules.js:29-61` | pattern | KEEP |
| Divert… | `:321-328`, `divert-rules.js`, `bay/popovers/divert.js` | plan/route (destination change) | KEEP as a route change |
| PAR terminal calls (once each, kept grey as a record), Show in PAR panel | `:332-344` | approach | KEEP |
| Carrier items | `:346-352`, `carrier-menu-rules.js` | carrier | out of scope |
| Edit remarks… | `:355-359` | marks | KEEP |
| Offset ⇥ | `:360-364` | — | DROP (gesture) |

### Gestures, keys, panel controls

| Feature | Where | Fact | Keep/drop/missing |
|---|---|---|---|
| Double-click = flip | `bay/strip-element.js:96-99`, `efsp-gestures.js:17` | — | DROP |
| Alt+click = offset | `bay/strip-element.js:92` | — | DROP |
| Shift+click = attention red | `bay/strip-element.js:89`, `efsp-gestures.js:25` | marks (colour) | KEEP as a colour; see BROKEN TODAY 13 |
| Right-click swatches / Ctrl+click cycle = highlight (refuses red) | `bay/popovers/highlight.js`, `highlight-colour.js` | marks (colour) | KEEP |
| Drag within a Rack = manual order | `bay/drag.js`, `strip-drag.js` | marks (manual order) | KEEP |
| Drag to another Bay/tab = state step or transfer | `bay/drag.js:311-383`, `bay/dispatch.js:110-125` | pending / Bay filter | REWORKED (Bays select) |
| ✕ Drop (armed 5 s) | `bay/strip-expanded.js:27-133` | done | KEEP (not named; see MISSING) |
| Undo slot (30 s) | `panel/undo-slot.js` | undo | KEEP |
| Dot commands `.find .stereo .mission .ff .undo .drop .bind .unbind .term .split .join .marsa .rendezvous .endmarsa .voidmarsa` | `dot-command.js`, `panel/dot-commands.js` | — | DROP (replaced by the command line) |
| + New Strip origins (role → strip type, Bay, start state) | `panel/create-strip.js`, `panel/create-strip-origins.js` | plan/route creation | KEEP; see GOAL RISK |
| Refusal banner, refused-cell reopen | `panel/refusal.js` | UI | KEEP |
| "Coordinated with" attestation line | `panel/control-attest.js` | control | KEEP; **MISSING** from the design |
| Release cards/lines, mode switch, notice | `release/*` | clr/rel (the DEP function) | KEEP |
| Runway status panel | `runway-status-panel.js` | runway status | KEEP |

### Scope (data block, label menu, gestures)

| Feature | Where | Fact | Keep/drop/missing |
|---|---|---|---|
| FDB/PDB/LDB by relation (mine, handoff in/out, PO), owner letter | `atc-scope.js:134-300` | radar-ID | KEEP; see GOAL RISK |
| Click: accept handoff/PO, ack emergency/CA/airspace/UNABLE, green/PDB staging | `atc-scope.js:436-486` | radar-ID / pending / alerts | KEEP |
| Label menu HDG/SPD/ALT | `label-menu.js`, `label-assign-rules.js` | lat/vert | KEEP; one grammar with the Strip |
| Scope gestures HDG drag, ALT wheel | `scope-gestures/*`, `assign-send.js` | lat/vert | KEEP; one grammar |
| TAG (start flight following), VFR ACCEPT/handoff/RECALL/CODE/RST | `label-menu.js`, `flight-following.js` | VFR-svc | KEEP |
| SUPPRESS conflict | `label-menu.js`, `conflict-suppress.js` | sep alert | KEEP (suppression not named in the design) |
| Callsign in the HIGHLIGHT colour, remarks as the last FDB line | `track-label.js:300-353`, `track-highlight.js`, `track-remarks.js` | marks | KEEP |
| Conformance tag on the FDB | `atc-scope.js:330-341` | lat/vert vs track | KEEP |

## MISSING (in today's client, not covered by the design)

- **Withdrawing a pending transition.** Today: "Cancel proposal" / "End coordination" (`strip-menu.js:73-79`) and the
  VFR "Recall handoff" (`flight-following.js:131-142`). STARS has handoff recall. The design names grant (one key)
  and refuse (UN), not recall.
- **The "coordinated with" attestation** (`panel/control-attest.js`, ADR 0101 DR-1): a heading or altitude written
  while the other Facility holds control is refused with a request for "coordinated with". The control fact says who
  may instruct; it does not say what happens when someone else instructs after coordination.
- **OPERATIONAL_REQUEST** (`strip-exchanges.js:60,100`, `bay/popovers/coordination.js:90-125`, approve/unable with
  stand-by). It is neither on the drop list nor named in "one mechanism". Guess: it is the "strip request / pilot
  request" kind of pending transition. Rule on it explicitly.
- **APREQ (Block 11)** is an FAA term (P/CG "approval request"). Folding it into remarks hides it. It probably belongs
  with the release request (a Center departure release). Guess.
- **MIN FUEL (9A-FUEL)** is an annotation today. "Minimum fuel" is a P/CG term, and it sits close to the emergency
  fact. Do not let it fall into remarks. I did not check the paragraph.
- **Military fields and their alerts:** HOOK 3F + GEAR chip, ORDNANCE 3G + HUNG, ALERT 14E + SCRAMBLE board line, MTR
  9G/9H + lost-comms advisory, ATO Mode 3 conflict + AR join. They are neither kept nor dropped.
- **TOFI fields on ATC Strips** (24A ARSPC, KEEP IFR, RSVC): only SREG maps to separation. "Carrier and Tactical come
  later", but these fields sit on CTR's IFR Strips today.
- **"+N" siblings** (the flight's other Strips at other Facilities, `strip-indicators.js:115-121`): with N Facilities,
  something must answer "where else is this flight held". The design's "facts of one strip" does not say what.
- **Drop / "done"** and the arrival "from X" mark are not named in the keep list (both small).
- **Conflict suppression** (`conflict-suppress.js`, ADR 0145) is not named under conflict alert.

## CONFLICT

- **ARCH-D7 against goals 3/4 and "only valid entries offered".** ARCH-D7 says "hand copies with a parity test, no
  shared package" (`altimetry.js:5-6`; `panels/efsp/airspace-validate.js:6`; the copies `time-chains.js:26-28`,
  `vfr.js:4`). Machines that are "self-contained" and used by "rules never only in the client" either ship once to
  both sides (this overturns ARCH-D7) or the server sends offers and pending transitions per Strip per Position (wire
  and protocol growth, recorded with `wire:record`). Decide before stage planning.
- **"Esc / outside click / commit closes every popup"** against guide §3.7 rule 5 / §7.4 rule 2 "Enter commits, Esc
  reverts, no auto-commit on blur", which `bay/block-edit.js:96-110` enforces. This is no conflict if an outside click
  means cancel, and a conflict if it means commit. Say which.
- **"Strips never move under the pointer"** against the placement model kept by the handoff's stage 1: Bays that
  imply states still pull a Strip on a state change, and accepting a proposal "relocates it OUT of the Coordination
  Bay" (`bay/popovers/coordination.js:25-37`). Today's answer is a board-wide double-tap guard (`bay/dispatch.js:35-45`,
  F-101). The design needs an explicit UI rule (freeze reflow while the pointer is in the Rack, or never reorder on a
  remote change). Bays as filters alone does not deliver it.
- **Highlight against attention:** highlight refuses near-red (`bay/popovers/highlight.js:13`, `highlight-colour.js`
  `isNearRed`), while attention is a separate flag that is red (`bay/strip-element.js:89`). "Strip colours" kept as
  one mark needs one rule for red.

## BROKEN TODAY (client)

1. **Seven handoff paths, each with its own UI and gates:** the NLA TransferStrip (`bay/nla-press.js`), the NLA
   cross-Facility `handoffTo` at a field with no AP (`efsp-nla.js:125-128`), Coordinate → HANDOFF
   (`bay/popovers/coordination.js`), ADR 0122 steps (`control-release-rules.js`), the VFR handoff
   (`flight-following.js:109-150`), the SFA "Hand off to PAR" (`sfa-state.js:81-102`) and hand-back (tactical). The
   scope's accept is an eighth entry (`atc-scope.js:436-447`). *Design fixes* (pending transitions).
2. **"Release" means two things on one Strip.** Handoff control release (NOT RELEASED, Request release…, RELEASE
   REQUESTED: `control-release-rules.js:83-96,117-129`) and the departure release (REQ REL, 14A RELEASE:
   `release/release-takeoff.js`). *Design fixes* if the control fact and the clearance/release fact use different
   words.
3. **11 client state-phase lists:** `formation-rules.js:18-21`, `scramble.js:33-40`, `runway-status-rules.js:52-58`,
   `combination-rules.js:16`, `divert-rules.js:14`, `pattern-rules.js:30-32`, `sfa-state.js:82`,
   `bay/popovers/airspace-entry.js:25`, `release/release-takeoff.js:14` (the same `ASKING_STATES` is in crc-sync
   twice: `release/release-auto-request.js:23`, `release/ops/request-release.js:10`), `release/release-rules.js:65`,
   `bay-views.js:52`. Plus 50 `'DROPPED'` literals in 37 client files. *Design fixes* (the surface/air fact; stage 0's
   `phaseOf` meanwhile).
4. **Dead mirrors kept alive by tests.** The owner tables and `canActOnState` (`efsp-nla.js:145-271`) have no runtime
   caller; `tests/efsp-nla-client.test.mjs` (229 lines) exists to keep them. `annotation-editor.js` is imported only
   as a side effect (`main.js:37`); `applyAnnotationLocally` has no caller. *Design removes them.*
5. **Drop is offered according to a label string.** `_canDropStrip` reads `nlaLabelFor(...) === 'Drop'`
   (`bay/strip-expanded.js:53`). *Design removes it.*
6. **Three write paths for HDG/ALT** (the Strip cell, the label menu, the scope gestures), each gated on
   `ownerPositionId` (`label-assign-rules.js:47-48`, `scope-gestures/assign-send.js`). Under ADR 0122 control may be
   with the other side, so the server answers with an attestation round trip. *Design fixes* if the client reads
   "may instruct" from the control fact and the three share the grammar.
7. **The scope works out radar ownership itself.** `atcRelation` derives the owner from coordination records and
   falls back to the first match (`owners[0]`, `atc-scope.js:166-171`). This is a client-only rule with a silent first
   pick (goal 2). *Design fixes* only if the radar-identification fact reaches the client as data.
8. **Coordination is allowed from exactly one state per strip type** (`COORDINATION_ELIGIBLE_STATES`,
   `efsp-nla.js:226`). A point-out is impossible on a DEPARTURE before HANDED_OFF, although FAA point-outs are not tied
   to a strip state. *Design fixes.*
9. **A board-wide double-tap guard** (`bay/dispatch.js:35-45`, `efsp-nla.js:276-285`) exists only because Strips
   reflow under the pointer. *Design removes the cause* (see CONFLICT).
10. **NLA labels are a client vocabulary keyed by state.** Special cases are patched on (`ARRIVAL_PATTERN_NLA_LABELS`,
    `TRANSFER_PRESS_VERBS`, `CARRIER_STATE_LABELS`, `efsp-nla.js:116-139`) while the server's `toState` drives what
    happens. *Design fixes*: a pending transition names its target.
11. **The menu re-derives each refusal reason by hand.** The "blockedBy" sentences repeat 4 times
    (`strip-menu.js:271-300`), and "not from <STATE>" appears twice (`:93,:108`). *Design fixes* if the server's
    offers carry the reason.
12. **The rejected-replica guard is the only guard for MARSA and correlation**, and it lives in the client
    (`bay/coordination-rules.js:38-49`, its own comment). *Design*: replicas and "dead copies" should not exist as
    Strips. Not stated; see GOAL RISK.
13. **Two colour flags with opposite red rules** (see CONFLICT).
14. **`tests/efsp-ui-reachability.test.mjs` is 3,176 lines**, a test god file that pins today's menus and Blocks. It
    must be rewritten with the design, not patched.

## CUT (client, under the design)

| Area | Files (lines) | Cut, approx. |
|---|---|---|
| NLA | `efsp-nla.js` 313 (keeps ~40: board stale, tactical exit); `bay/nla-button.js` 25; `bay/nla-press.js` 55 (keeps ~25 as the receiver pick); life block in `strip-view.js` ~50; `bay/dispatch.js` double-tap ~25; `release/release-takeoff.js` 78 (~50); `_canDropStrip` ~10 | ~450 |
| Dot commands | `dot-command.js` 27 + `panel/dot-commands.js` 377 (the verbs come back as command-line entries) | ~400 |
| Paper gestures except colours | `efsp-gestures.js` (offset, flip), `bay/strip-element.js:89-99`, the offset menu item, gesture metric keys | ~30 |
| Annotation zoo | `annotation-editor.js` 39 (dead); ~30 annotation Block entries + titles in `strip-template.js`; annotation history narrows to the facts | ~100 |
| Per-strip-type menu and offer rules | `strip-menu.js` 441 → ~120 generic renderer (−320); `bay/authority-mirror.js` 101 (−90); `bay/coordination-rules.js` 49 (−40); `control-release-rules.js` `handoffSteps`/ops (−60); `pattern-rules.js` (−40); `divert-rules.js` 74 + `bay/popovers/divert.js` 65 (−100, the form folds into a route change); `formation-rules.js` grants/states (−50); `panel/create-strip-origins.js` 104 (−70 if the server offers origins); `bay/popovers/coordination.js` gates + TRAFFIC/AIT/OPREQ (−80); `bay/popovers/airspace-entry.js` gates (−30); `sfa-state.js` offer (−25); `flight-following.js` `can*` (−30); `runway-status-rules.js` owners/state lists/offers (−150 of 435); `label-assign-rules.js` (−30) | ~1,100 |
| Client-computed alerts that are hand copies | `scramble.js` pure half (~100), `ordnance-advisory.js` (~90), `combination-rules.js` `luawInUse` (~15). The server already has all three | ~200 |
| Dropped features | TRAFFIC, AIT, `isAitAuthorizedFor`, `ATC_HANDOFF_PRIMITIVES` 'AIT'; EDCT/CFR (14B, 14C, stamp texts); 5A DEGR (Blocks, enum, face rule, 2 popover warnings); moot obligation labels | ~80 |
| **Production total** | out of 26,397 lines in `panels/efsp/` | **~2,350 (~9%)** |
| Optional: the server describes fields | the Block Map copy in `strip-template.js` (~400 of 1,147) + `tests/efsp-block-map-parity.test.mjs` 208 | +~600 |
| Tests that go with it | `efsp-nla-client` 229, `client-mirror-parity` ~120 of 177, `client-rule-tables-parity` ~80 of 108, `efsp-coordination-client` ~150 of 173, `efsp-runway-status-client` ~300 of 622, `efsp-scramble-client` 180, `efsp-ordnance-client` 219, `efsp-twr-pattern` 99, `efsp-divert-rules` 57, `efsp-formation-rules` ~60, `efsp-control-release-client` ~100, `overflight-shared-state-names` 80, `efsp-annotation-model` 54, `efsp-dot-command`, `efsp-gestures`, `efsp-nla-button`, `nla-also-client` (carrier, later) | **~1,800** |

New client code the design needs (guess): the command-line grammar and parser shared with the scope (~300), one
pending-transition row renderer (~100) and one offered-entries menu renderer (~120). Net is clearly negative.

## GOAL RISK

### Goal 4: the client decides a rule (client file → server twin, parity test)

| # | Client rule | Server twin | Parity |
|---|---|---|---|
| 1 | `efsp-nla.js` NLA labels keyed by state, owner tables, `canActOnState`, `COORDINATION_ELIGIBLE_STATES`, `TOFI_ELIGIBLE_STATES`, `HANDOFF_DIRECTION`, `COORDINATION_OP_KINDS` | `crc-sync/src/efsp/authority/index.js`, `authority/strip-types/*.js`, `permission.js`, `board/coordination.js`, `board/tofi.js` | `efsp-nla-client`, `client-mirror-parity`, `efsp-coordination-client` |
| 2 | `bay/authority-mirror.js` `PRIMITIVES_TAKEN/PROPOSED`, `AIRSPACE_ENTRY_ROLES`, `CONVERT_TO_ARRIVAL_ROLES`, `HAND_BACK_TO`, `TOFI_ANSWERED_BY` | `permission.js` grants, `authority/op-kinds.js`, `authority/positions/tactical.js` | `efsp-coordination-client`, `client-mirror-parity` |
| 3 | `strip-menu.js` every item's availability and reason | spread over `board/ops/*` | none (only `efsp-ui-reachability`) |
| 4 | `control-release-rules.js` `handoffSteps` (which step next) | `board/handoff-control.js` | `client-rule-tables-parity` (op names only) |
| 5 | `pattern-rules.js` `PATTERN_CONVERSIONS`, `PATTERN_ROLE` | `board/ops/pattern.js`, `authority/positions/civil-atc.js` | `efsp-twr-pattern` |
| 6 | `divert-rules.js` `DIVERT_ROLES`, `DIVERTABLE_STATES` | `board/ops/divert.js`, AP_CTR_ONLY grant | `efsp-divert-rules` |
| 7 | `formation-rules.js` strip types, ground states, roles | `formationEligibility`, family `groundStates` | `efsp-formation-rules` |
| 8 | `runway-status-rules.js` `RUNWAY_STATUS_ACTION_OWNERS`, gated states, gear check, actions offered | `runway-status.js`, `authority/positions/civil-atc.js` | `efsp-runway-status-client`, `client-mirror-parity` |
| 9 | `scramble.js` pure half (pre-airborne, ground states) | `alert-scramble.js` | `efsp-scramble-client` |
| 10 | `ordnance-advisory.js` `hungOrdnanceAdvisoryFor` incl. runway resolution | `runway-status.js` | `efsp-ordnance-client` |
| 11 | `combination-rules.js` `LOCAL_ROLE`, `NON_LOCAL`, `luawInUse` | `combination.js`, `efsp-ws.js:353-355` `LUAW_WHILE_COMBINED` | `client-rule-tables-parity` (roles only, not the states) |
| 12 | `sfa-state.js` `FINAL_HANDOFF_SENDERS/RECEIVER_ROLE`, INBOUND gate | INCIRLIK_CAPABILITIES, `par-final.js` | `efsp-sfa-client` |
| 13 | `strip-template.js` Block Maps (required, target, interlock), `isBlockEditable`, `RELEASE_ANSWER_BLOCKS`, `CONFIRM_VACATED_ELIGIBLE_BLOCKS`, `ENUM_CLEARABLE_BLOCKS` | `block-map.js`, `flight-data-store.js` setters | `efsp-block-map-parity` (maps only; the editability rules are client-side) |
| 14 | `entry-block.js` `parseEntryBlock` | `strip-util.js` `_validateAltitudeBlock` | **none** (only exercised in `transit-rules.test.mjs`) |
| 15 | `bay/dispatch.js` `_handBackBayFor` | `board/placement.js` `bayForNewOwner` | **none** |
| 16 | `release/release-rules.js` `controllerAt` | `position-store.js` `consolidatedAt` | **none** found |
| 17 | `release/release-takeoff.js` REQ REL (LC role, `ASKING_STATES`) | `release/ops/request-release.js:10`, `release-auto-request.js:23` (two server copies) | **none** |
| 18 | `panel/create-strip-origins.js` `CREATE_STRIP_ORIGINS` (who creates which type, in which Bay, CD at PENDING_CLEARANCE, GCI at ON_STATION) | `permission.js` `canCreateStripType`; `board/ops/create-strip.js:45-60` checks only the Bay's implied state | `client-rules-by-role` (a snapshot, not server parity) |
| 19 | `label-assign-rules.js` / `scope-gestures/assign-send.js`: the owner may assign | `strip-ops.js` NOT_OWNER + the ADR 0122 control axis | **none** |
| 20 | `bay/coordination-rules.js` replica / rejected replica | `strip-ops.js` `isRejectedReplica`; **client-only for MARSA and correlation** (its own comment `:38-46`) | **none** |
| 21 | `atc-scope.js` `atcRelation`: who owns the track, handoff in/out, PO | **none** (client-only; the server's `presentation.js` decides fields, not ownership) | **none** |
| 22 | `bay/strip-expanded.js` `_canDropStrip` | `board/ops/drop-strip.js` guards | **none** |
| 23 | `transit-rules.js` offers, `airspace-rules.js` `airspaceActionsFor` | `authority/airspace.js`, `airspace-store.js` | `airspace-capabilities-parity` (roles) |
| 24 | `flight-following.js` `can*` (VFR Bay, handoff targets) | VFR op grants | `efsp-vfr-client`, `vfr-parity` |
| 25 | `efsp-state.js` `getEfspRack` | `board-store.js` `getRack` | comment only |

The other hand copies (not rules, but also parity-held): `time-chains.js` (byte copy), `vfr.js`, `roles.js`,
`wire-protocol.js`, `altimetry.js`, `radio/bands.js`, `airspace-validate.js`, `airspace-capabilities.js`,
`jurisdiction-geometry.js`, the `airspace-geometry-model.js` fingerprint, `format.js` `formatZuluHhmm`, `geo.js`
`haversineM`.

### Goal 2 (fixed counts, defaults, first picks) in the client

- Role-keyed tables that need editing for a new role or Facility kind: `COMPACT_BLOCKS_BY_ROLE`
  (`strip-fields.js:96-125`), `CREATE_STRIP_ORIGINS`, `PRIMITIVES_TAKEN/PROPOSED`, `FORMATION_ROLES`,
  `RUNWAY_STATUS_ACTION_OWNERS`, `PATTERN_ROLE`, `FINAL_HANDOFF_SENDERS`, `DIVERT_ROLES`. They are keyed by role, not
  id, so they pass `no-position-ids`, but each is a hand edit per new flow.
- Silent first picks:
  - `atc-scope.js:170` `owners[0]`
  - `label-assign-rules.js:55` `owned[0]`
  - `release/release-rules.js:60-66` "else its first Bay"
  - `bay/dispatch.js:136` "first Bay implying none" (the hand-back)
  - `strip-template.js:800` `BLOCK_MAPS[stripType] || DEPARTURE_BLOCK_MAP` (DEPARTURE as the default strip type, also
    in `blockLabelFor`, `isBlockEditable`, `editRedirectFor` defaults)
- One field per Strip: `runwayForStrip` resolves one runway, and the release reads `airfieldsReleasedAt`. Both are
  data-driven, fine.

### Goal 3 (machines without I/O or UI): what the client should not carry

- `strip-menu.js`, `strip-exchanges.js` and `control-release-rules.js` mix fact logic (which step is next, who holds
  control) with DOM builders. If the machines answer `offers(strip, position)` and `pending(strip, position)`, these
  files become renderers only.

### God files over ~300 lines (client, ATC-relevant)

`strip-template.js` 1,147; `geojson.js` 983; `bay/block-edit.js` 553; `atc-scope.js` 525; `panel/create-strip.js`
521; `strip-menu.js` 441; `runway-status-rules.js` 435; `efsp-ws.js` 408; `panels/track-panel.js` 405;
`efsp-state.js` 403; `airspace-validate.js` 396; `panels/radar-panel.js` 390; `bay/drag.js` 385;
`panel/dot-commands.js` 377; `ato-import.js` 376; `track-label.js` 360; `runway-status-panel.js` 351;
`airspace-draft.js` 347; `bay/strip-expanded.js` 340; `airspace-editor.js` 334; `airspace-layer.js` 334;
`jurisdiction-section.js` 332; `efsp-metrics-client.js` 331; `label-menu.js` 329; `strip-fields.js` 325;
`panel/tabs.js` 318; `airspace-geometry-model.js` 315; `efsp-nla.js` 313. Out of scope but large: `par-panel.js` 674,
`marshal-panel.js` 602, `carrier-map-panel.js` 493. Test: `tests/efsp-ui-reachability.test.mjs` 3,176.

The design removes or shrinks `strip-menu.js`, `panel/dot-commands.js`, `efsp-nla.js`, `bay/block-edit.js` (one
grammar instead of four edit kinds) and `runway-status-rules.js`. `strip-template.js` splits naturally per fact (Block
Map, titles, time chains, value resolution). `atc-scope.js` loses `atcRelation`'s ownership logic if radar-ID is sent.
