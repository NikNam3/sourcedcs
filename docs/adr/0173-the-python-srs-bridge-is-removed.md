# 0173: The Python SRS bridge is removed

**Status.** Accepted (2026-12-02). [SOURCE-DEFINED]: decision H185 (remove `lxsrs_v2` from crc-desktop) and the
human's ruling of 2026-12-02 (H188: remove it now). Carries out ADR
[0158](0158-the-radio-is-part-of-crc-desktop-position-radios-and-linked-frequencies.md) §7 and build step 6, and
**amends** §7's precondition: the removal no longer waits for the built-in radio to be tried on a real SRS server on
Linux and Windows.

## Context

Since crc-desktop 2.2.0 two SRS clients shipped side by side behind `config.json` `radioClient`: the built-in one
(`app/srs/` and `app/public/js/radio/`, ADRs 0158 to 0161, the default everywhere since H186) and the Python bridge
`lxsrs_v2` (a venv provisioned at first run, the `/srs-api/` proxy, `srs-radio.js` and its RADIO (PYTHON) panel). H185
planned the bridge's removal once 2.2.0 was final. On 2026-12-02 the human ruled to remove it now, knowing the
built-in radio has not yet been hand-tested on a real SRS server or on Windows.

## Decision

1. **crc-desktop has one SRS client, the built-in one, on every platform.** Removed: `crc-desktop/python-pkg/`,
   `lxsrs-setup.js` and its test, the copies-identical test, `scripts/sync-lxsrs.sh` and `check-lxsrs-sync.sh`, the
   venv provisioning and the bridge spawn in `main.js`, the `build.linux.extraResources` entry, the `/srs-api/` proxy
   in `app/server.js`, `srs-radio.js`, `srs-radio.css`, the old RADIO panel (dock id `radio`) and the settings SRS tab
   only it read, and the `radioClient` switch (`RADIO_CLIENT` in `/js/config.js`, `CRC_RADIO_CLIENT`,
   `radioClientFor`). The `/srs` socket no longer sends an `enabled` flag. `config.json` loses the bridge's keys
   (`srsApiPort`, `freqs`, `txFreq`, `defaultFreq`).
2. **Old settings are ignored, not migrated.** A `radioClient` key, or any of the removed keys, left in a
   `config.json` is not read. An `lxsrs-venv` directory under `userData` is left where it is (the human may delete it).
   A saved dock layout that holds the old `radio` panel cannot be restored and falls back to the default layout, which
   opens the radio; this is the path the removed Squawk C/S `calls` panel already takes (U-PANELS-GHOST). The built-in
   radio keeps its dock id `radio2`, so layouts that hold it are kept.
3. **The repo's top-level `lxsrs_v2/` stays**, and with it the `.#srs` nix dev shell. Nothing runs it any more; it is
   the reference the Node port's fixtures are generated from (`crc-desktop/tests/fixtures/srs/make-fixtures.py`,
   `make-voice-processor-fixture.py`, run by hand), which now read it directly instead of the vendored copy.

## Consequences

- No Python, pip or network access at first run; the Linux AppImage and the Windows installer ship the same radio.
- A fault in the built-in radio on a real SRS server or on Windows has no fallback client. The fix is a new release.
- Deleting `lxsrs_v2/` later takes the fixture generators with it (they would then be frozen at their committed JSON).
