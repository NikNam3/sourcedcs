# DES-RELEASE-2, lane C (client): departure releases on request

**Goal:** crc-desktop draws what crc-sync decides (ADR 0174): the per-runway switch row and the request cards on the
release Position's departures Bay, the "Released, not yet airborne" lines, the release on the tower's Strip (`14A`
text, REQ REL, LUAW and CTO side by side), and the one grey line to tower and CD when a switch moves. No rule is
decided here that the server already decides: the Strip's `release` stamp and `nla.also` are read as sent.

**Spec:** `docs/wip/DES-RELEASE-2.md` (§3.7 table, §4 module layout, §6 e2e), its mockup, the wire in
`docs/wip/RELEASE2-PLAN-S.md` "The wire", H189 (`docs/parallel/decisions.md`: the server's AUTO revert is an ordinary
switch change).

## Global constraints

- Branch `release2-client`, worktree `../sourcedcs-release2-client`. Edits only `crc-desktop/**` and docs. Not merged,
  not pushed.
- Native ES modules, no import cycle, no `window.*` globals; specs reach modules only through `e2e/helpers/modules.js`.
- Rules name roles (`roles.js`) or read the wire's Position lists, never a Position id. Several candidates: every one
  shows the card (one per release Position's Bay), the Position whose Bay it is answers. Never a first pick.
- Dark cockpit: grey unless a problem (an open request's amber edge and tab count, a void or withdrawn release).
  No phraseology.
- One job per file, split before ~300 lines. One commit per task, `Co-Authored-By: Claude Opus 5.5` last.
- Tests with `nice -n 19`: both unit suites; the new e2e specs only, at most 2 shards.

## Module layout (`app/public/js/panels/efsp/release/`, new)

| File | Job |
|---|---|
| `release-store-client.js` | the store mirror (leaf): airfields, requests, replace/delta, the switch changes a delta made |
| `release-rules.js` | pure: who holds a Position (consolidation counts), whether an airfield shows its switch row, which requests are cards and which lines for a Position, the release Bays |
| `release-text.js` | pure: the `14A` text and its amber, REQ REL's condition, a line's and a card's texts |
| `release-send.js` | `sendEfspReleaseMutation` (the family's one sender) |
| `release-messages.js` | the delta, the ack and the store redraw handlers |
| `release-modes-view.js` | the per-airfield switch row (scene 1) |
| `release-card.js` | one request card and its answer (scenes 2, 4) |
| `release-lines.js` | "Released, not yet airborne" (scene 3) |
| `release-section.js` | mounts the three on the release Position's departures Bay |
| `release-takeoff.js` | the Strip's REQ REL and CTO buttons beside LUAW |
| `release-notice.js` | the grey switch-change line to tower and CD |

Changed: `efsp-state.js` (`STORE_SYNC` gains `releases`, the snapshot's `releases`), `efsp-change-bus.js` (topic
`releases`), `bay-view.js` (keeps the section, mounts it), `strip-view.js` (the two buttons, the CTO reason line),
`bay/strip-signature.js` (`strip.release`), `strip-fields.js` (`14A` off AP and CTR, shown by the stamp),
`bay/block-edit.js` (`14A` text; 14/14A/14D read-only: only the answer writes them), `strip-template.js`,
`panel/tabs.js` (the waiting count on the Bay tab), `main.js`, `index.html`, CSS, `e2e/helpers/modules.js`,
`tests/ws-message-contract.test.mjs` (the three release types handled).

## Tasks

- [ ] **C1 store mirror and wire.** Mirror, `STORE_SYNC` entry
  `{ key: 'releases', seqKey: 'releaseSeq', epochKey: 'releaseEpoch', gapFromDeltas: false }`, handlers, sender, the
  contract test's three entries removed. Tests: replace/delta/gone, the store redraw registered, the cursor adopted.
- [ ] **C2 the tower's Strip.** `14A` by the stamp (hidden for SELF and AUTO; `RELL`, `RELL 1432`, `REL 1440`,
  `HOLD +10`, `HOLD`, `EDCT`, `CFR`; amber when void or withdrawn), off AP's and CTR's faces (§8.2, U5 test),
  read-only; REQ REL only while not released and not asked (RELEASE_REQUIRED or void); CTO beside LUAW from the
  server's `nla.also` (disabled with its reason line when refused); the signature covers the stamp.
- [ ] **C3 departure's Bay.** Switch row per airfield while a tower Position is held by another controller; cards
  (OPEN amber edge, HOLD grey) with RELEASED / REL AT… / HOLD…, HDG, ALT (the stereo route's initial altitude),
  VOID; lines, amber past the void, a tap reopens the card; the waiting count on the Bay tab.
- [ ] **C4 the switch-change line** to the airfield's tower and CD Positions (not to a release Position holder), one
  grey line per runway end, dismissed by a click.
- [ ] **C5 e2e** `release2.spec.js`: LC/AP split on ON REQ (auto request, RELEASED, CTO); one controller holding the
  whole stack on ON REQ (no request, no row, CTO at once); the mockup's scenes as screenshots.
- [ ] **C6 docs:** usage guide §7 (what each Position sees), release notes "Unreleased".
