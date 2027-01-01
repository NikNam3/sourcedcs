# Deck show

Every visual and audio thing of the flight deck, and for each one a test that shows it in DCS. The list is [FEATURES.md](FEATURES.md).

It moves nothing by itself and has no planner: fixed places and short fixed paths only. The deck movement algorithm (branch `deck-crew`) is the other work and is not copied here. Reused: the `SourceGround` hook's deck orders for jets, `tower-trial/trial.c` (`trial30.dll`) for ship, crew and vehicles, and the methods of `tower-trial/ship3.js` and `line.js`. New: `native/extra.c`, for the ship's speakers and an aircraft's moving parts, which `trial.c` does not have. `native/build.sh` makes `showtrial.dll`, `trial.c` with more signs and a height for a walk order.

## Check, on this PC

    node test.mjs                                          # every step against a make-believe DCS; the Lua parses
    nix shell nixpkgs#lua5_1 -c lua test_stage.lua          # the mover drives, tows, stops

This proves the program, **not** that DCS shows anything.

## Run, in DCS

Changes on the DCS machine (each needs a yes):
1. Build (`sh native/build.sh`) and copy `native/showtrial.dll` and `native/showextra.dll` to `Saved Games\DCS.dcs_serverrelease\Scripts\SourceGround\`.
2. Start the mission `assets/STT_v21.4.9_DAY_CAVOK_carrier-show.miz`: the carrier mission plus the sounds and cards. Players install nothing. It has 24 walking crew; build it with `python3 -I assets.py <carrier mission> --deck-crew` (50 walking crew, the only people who count as crew). With the option on, one jet jumped up and down in an earlier test mission (2026-12-30).
3. Switch crc-sync's deck orders off (`carrier-mission/prod/switch-off.sh`), or it works on the same deck.

Then, with the tunnel up (`../ground-trial/tunnel.sh`), you in the game on the carrier:

    node show.mjs run S T          # groups by letter, or single ids, or all
    node show.mjs run M A01 A02         # --unit <your unit name> with --force, where others are on
    node show.mjs run P09 --risky       # only on an otherwise empty server
    node show.mjs run P10 --risky --ai <AI jet unit> --cat 1
    node show.mjs clear

After each step it asks whether you saw it; the answers go to `results.jsonl` and into FEATURES.md.

`--at f,r` moves the stage (metres ahead and right of the ship's middle; default -48,-14, to port of the mission's own deck objects). `--jet` names the cold jet (default `CRCDECK-CVN72-310`, a parked Hornet of the carrier mission).

## Risks

- P15 writes into the running server's memory (the walking speed). The riskiest step after P09: empty server.
- P14, C02, H01 send animations never sent before, like P09: empty server first, `--risky`.
- W04 removes a parked jet and makes it again.
- P09 sends something to players that was never sent before. A related gesture call froze DCS on 2026-12-30.
- J05 writes into a live aircraft's model; P10 takes a catapult crew over.
- S04 and J03 move an elevator: nobody may stand at a player spot on a lowered one.
- The ship must be level; the program refuses above 0.3 degrees of heel.
