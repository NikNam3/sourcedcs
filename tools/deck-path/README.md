# deck-path: where the deck crew's planning is worked out

A backup of the workbench, not part of any service. Nothing here is built, tested or deployed.

- `areas/`: the areas, the end states and the path finder. `NOTES.md` says what was found. `crc/` is the path finder the older pages use, `crc4/` the one with the line (`way-line.js`, `way-bend.js`), only their `src/flight/ship/deck`: the rest of crc-sync is taken from this branch. `t8/`, `r7/`, `t7/`: the plans it is measured on. `old/line-1/`: earlier versions of the line.
- `plan/`: the planner of the tow order (`planner.diff`, `way-finder.diff`), its best plans (`best/`) and all 72 (`s14/`).
- `sim/`, `editor/`, `why/`: the simulator, the deck editor and the explainer page, sources only.

Left out: built pages (`deck-*.html`), older runs, photos. `DEV` in a path stands for the folder the checkouts are in; `home.sh` takes the home PC from `DECK_HOME_PC`.
