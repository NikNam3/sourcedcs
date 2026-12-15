# Several actions on one line: implementation plan

> Executed inline on `sm-s3` (superpowers:executing-plans), no subagents, self-reviewed (the human's standing rules).

**Goal:** a typed line may hold several actions, entered all or nothing as one history item.
**Architecture:** `flight/line/` folds the engine over the line: parse the longest command, apply it, go on from there.
`store.enter` commits the one item. The wire's entry, its CHOOSE entries and the suggestions all go through the fold.
**Spec:** `docs/wip/STRIP-LINE.md`. **Tech:** Node CommonJS (crc-sync), ES modules (crc-desktop), node --test, Playwright.

## Global constraints

- Test first. `nice -n 19` on every run. Files stay small, one job each.
- The wire protocol stays 11 (unshipped). `npm run wire:record` after the wire changes.
- No rule in the client. No explanation text in the UI.

## Review focus

1. A typo behind a complete command (`H KEMER EFC 2560`) says what is wrong with it, not "not an entry: EFC".
2. `VIA KEMER TARSU L090` turns left; `VIA KEMER UL620 TARSU` still has its airway.
3. A line typed before someone changed one of its facts is refused whole; Enter again takes it.
4. Nothing of a refused line is left: world, history, beacon codes, requests, the sequence.
5. An undo after a restart: the item's cause is read back from the file.

## Task 1: the grammar stops where an action ends

Files: `grammar/{words,surface,lateral,clearance,index}.js`; tests `flight-{surface-pattern,route-words,grammar}.test.mjs`.
Produces `isValueWord(word)`, `isExtraWord(refusal)` (words.js: the refusal of a word too many), and from the router
`splitAttest(words, ctx) -> { words, attest }`, `wordsOf(text)`, `parseWords(words, attest, ctx)`.

- [ ] Tests: `T A B 05 240`, `T A L090`, `T A B 05 LC` are BAD_ARGS `unexpected …`; `T A 05 B` still parses;
      `VIA KEMER TARSU 240` UNKNOWN_FIX 240; `VIA KEMER L090` BAD_ARGS; `VIA KEMER L620 TARSU` parses; the same for `C VIA`.
- [ ] Implement, run, commit.

## Task 2: the fold

Files: create `flight/line/{split,stands,fold,index}.js`, `tests/flight-line.test.mjs`; `refusal.js` gets `REPLACES_EARLIER`.

- `split.js`: `nextAction(words, attest, ctx) -> { words: n, parsed } | refusal` (longest first; a place takes the whole).
- `stands.js`: `statedBy(item, subjectId)`, `replacedBy(...)`: the spec's rule 5 over vertical, lateral, speed, surface
  (runway end, landing type) and frequency (position, outside); crossings are compared one by one.
- `fold.js`: `foldLine(world, line, ctx) -> { steps, refusal?, rest }`, line `{ hat, sessionHats, subjectId, text, basedOn,
  anyHat }`, step `{ from, words, world, item, fact, before }`.
- `index.js`: `enterLine(world, line, ctx) -> { world, item } | refusal` (`action`: the failing action's words, only when the
  line has more than one; a CHOOSE also `before` and `rest`).

- [ ] Tests: every row of the spec's table; rules 1-8 and 10; Review focus 1, 3 and 4; one action gives the same item as
      today; a line's cause is `{ subjectId, line: [cause, …] }`; undo takes it back whole.
- [ ] Implement, run, commit.

## Task 3: store and wire

Files: `store/flight-store.js` (`enter(line)`), `store/persist-shapes.js` (the cause), `wire/{handle,messages,frames}.js`,
`suggest/{index,retype}.js`; tests `flight-{wire,store-persist}.test.mjs`, the kits.

- `flight-entry` carries `basedOn: { facts: { name: version }, relations: { id: version } }`; `fact` and `basedOnVersion` go.
- The ack's refusal may carry `action`.
- `dryRun` and `retype` go through the fold; a CHOOSE's `entries` are whole lines.

- [ ] Tests: a line over the wire is one delta and one item; CHOOSE in the second action answers whole lines; stale in the
      second action refuses all; another own hat's action is made as that hat; Review focus 5.
- [ ] Implement, `npm run wire:record`, run, commit.

## Task 4: suggestions behind the first action

`flight-suggest` takes `text?` (finished words); the answer carries `parts: [{ before, words }]`: without text one part, `before`
''; with text one part for going on with the last action and one for the next. Files: `suggest/index.js` (`suggestLine`), wire.

- [ ] Tests: `L090 060 ` offers `S`, not `C`; `L090 ILS` goes on as `ILS 05`; a refused line has no next part.
- [ ] Implement, run, commit.

## Task 5: the client

Files: `flight-ws.js`, `strip-actions.js`, `line-runner.js`, `field-editor.js`, `suggestions.js`, `command-line-{model,view}.js`,
`refusal-words.js`, `runway-menu.js`; their tests; e2e helpers.

- `sendEntry(hat, id, text, basedOn)`; `versionsNow` keys relations by id; the second message as another hat goes.
- `matchLine(typed, parts) -> [{ ...word, before }]` (model); a chip shows the word and enters the whole line.

- [ ] Tests, implement, both suites, Playwright `strips-*`, commit.

## Task 6: docs

`strip-commands.md`, `efsp-usage-guide.md`, `DES-STATE-MODEL.md` §7, ADR 0177/0178 amendments, `decisions.md` H290, the S4 handoff.
