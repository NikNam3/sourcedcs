# 0178: The strip client displays what the server describes

**Status.** Accepted (2026-12-15; state-model stage 3, built on `sm-s3`; the human tried it the same day). Design
`docs/wip/DES-STATE-MODEL.md` §5.7, §6.1, §7; plan `docs/wip/STATE-MODEL-PLAN-S3.md`; rulings H195–H198, H205, H279–H286
(`docs/parallel/decisions.md`). Everything here is ours (`local`) but the paragraphs cited.
**Builds on** ADR 0177 (the records and the flight wire). **Replaces** the panel stage 2 cut: the Board's Strips, Bays, NLA
button and client rule mirrors (ADRs 0012, 0013, 0056, 0100, 0140, 0164 as far as they describe the client).

## Context

The old client held copies of the server's rules under parity tests (ARCH-D7): who may press what, which state comes next,
which cell takes what. Every rule was written twice, and the copies set the limits of the UI. Stage 2 removed the
client with the old model. The server now answers, per strip and Position, what each fact says, whether this Position may write
it and why not.

## Decision

1. **The client holds no rule** (H197). It shows records and field descriptions, sends typed text, and shows the answer. A
   change is on the strip only after the server took it: never optimistic. `tests/flight-client-no-rules.test.mjs` fails
   when a file of `panels/flight/` quotes a fact state or a typed word; the three display maps (`fact-text.js`,
   `strip-marks.js`, `word-notes.js`) turn states into text and are the exception, with a short list of words that have a
   button or a label of their own.
2. **The server offers the words.** `flight-suggest { hat, subjectId, text? }` answers every entry that is valid now for one strip
   and Position (`crc-sync/src/flight/suggest/`): candidates from the facts, each tried on the real engine without being kept.
   An offered word is taken as it stands. A word that is not offered may still be typed; the server then decides.
3. **One command grammar of five rules** (H285, H286), for the line, the field boxes and the menu: a value alone is the
   instruction; else the verb, then its object; `@` is where or when; `X` cancels; `E` expects and `R` reports. A runway
   clearance always has its verb. What can mean two things is asked (`CHOOSE`), never guessed. The list is
   `docs/strip-commands.md`, and a test runs every example in it through the grammar. No two words may differ only by a space.
4. **Strips stand where their facts put them** (H198): at most three sections per Position, in the facility file's order,
   sorted by the server. A drag changes only the order, which is the Facility's own mark. A flight listed by two Positions
   of one controller stands in both (H280). Places hold still while the pointer is over the list.
5. **One kind of button.** A strip's face has a blue button only for a request addressed to this Position (H195), and `CI`
   for a flight that was sent to it. Everything else is a field, or the `⋯` menu. The client suggests no next action.
6. **Dark cockpit.** Grey is normal, amber waits or blocks, red failed. A normal flight has no marks. Explanations are
   tooltips only.
7. **The keyboard is taken only when asked for**: by a click on a strip or its target, so a push-to-talk key keeps working.
   Nothing commits on blur. Every popup closes on Esc and on an outside click, and cancels.
8. **A stale entry is refused, not merged.** An entry carries the version of everything on the strip as it was read; `STALE_FACT` shows
   on that strip's line and the typed text stays.
9. **The scope reads the same record** (`atc-relation.js`, `contact-facts.js`): owner, handoff, point-out and the assigned
   values of a data block come from the flight, with no second copy. From the accept on, the block shows the receiver's
   letter, also while control moves later (STARS changes the position symbol at the accept); the strip still names the holder.

10. **One call is one line** (H290, amendment of 2026-12-15; `docs/wip/STRIP-LINE.md`, `crc-sync/src/flight/line/`). A line is
    one action or several with nothing between them: the longest run of words the grammar takes as one command is one
    action. They apply from left to right, all or none, as one history item, so one undo takes the line back. An action
    that would take back an earlier one of its line is refused (`REPLACES_EARLIER`), unless the earlier only leads to it (a
    vector before an approach clearance, 5-9-1). An altitude with a crossing (4-5-7) and a speed with an approach clearance
    (5-7-1 e) are said together and both stay. An action says what it changes on its own fact or names; what merely
    follows from it, as a missed approach from `GA`, is no instruction. The server decides as which of the session's
    Positions each action is made. `flight-suggest` with the finished words of the line answers `parts`, each with the text
    `before` its words.

## What the try-out changed on the server

- An empty Position is covered up the ladder (H282). A flight still goes through each Position (H283). `OPS` files flight
  plans and works no strips: they post to `CD` or whoever covers it (H303). Center covers an empty approach's airspace
  only, with the openAIP round (H284).
- `LC` and `AP` may make a strip (H281).
- `CTO` (typed `TO`) is taken from a taxiing flight (7110.65 3-9-10), but not while a runway on its taxi route is still to be
  crossed (3-9-10 d).
- A closed runway refuses takeoff, landing and touch-and-go clearances (3-3-2), with `RUNWAY_NOT_OPEN`; not a low approach.
- A filed plan given on leaves the list of the Position that gave it.

## Module layout

`crc-desktop/app/public/js/panels/flight/`:

```
flight-store.js        leaf: applies the frames, answers the state; a gap asks for a resync
flight-ws.js           the senders and their acks; a dropped socket answers CONNECTION_LOST
flight-messages.js     registers the frames, marks the change bus
selection.js           leaf: the selected strip, shared with the scope
fact-text.js · strip-marks.js · word-notes.js   the display maps
refusal-words.js       a refusal as a short sentence
strip-rows.js · strip-model.js                  pure: which strips stand where; one strip as data
strip-view.js · section-view.js · head-view.js · element.js   DOM
command-line-model.js · line-runner.js · command-line-view.js   what a line means · does · its field, chips and keys
suggestions.js         asks for and keeps the valid words
strip-actions.js · strip-line.js                what a click sends; the panel's one line of outcome
popup.js · popup-parts.js                       the one popup
field-editor.js · strip-menu.js · runway-menu.js · new-strip.js   one popup content each
strip-drag.js          reorder
bind-pick.js · contact-click.js · contact-facts.js   the strip and the scope
strips-panel.js        mounts and redraws
```

Server: `crc-sync/src/flight/line/` (`split.js`, `fold.js`, `stands.js`, `index.js`), `src/flight/suggest/` (`index.js`, `candidates.js`, `retype.js`), `src/flight/grammar/route-words.js`.

## Trying it

`npm run try-out` in crc-desktop starts its own SOT, crc-sync, fake DCS and SRS with aircraft that do what their strip says,
and a played Center. It is a kept tool: the gate of every later stage needs it.

## Consequences

- A new fact, state or word is server work plus its text in a display map; the guard and the fact-text test name what is missing.
- Every entry costs one round trip. On the squadron's server that is not noticed; with the link down nothing can be entered.
- The wire protocol stays 11, unshipped until v2.6.0.
- Stage 4 puts the alerts and the add-ons on the same strips (`docs/wip/STATE-MODEL-S4-HANDOFF.md`).
