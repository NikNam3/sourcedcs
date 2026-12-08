# SRS fixtures

`srs-fixtures.json` and `voice-processor-fixture.json` are bytes and samples the Python SRS client `lxsrs_v2`
produced (its `protocol.py`, `models.py` and `audio.py` VoiceProcessor). The Node port in `app/srs/` and
`app/public/js/radio/` is checked against them (`tests/srs-protocol.test.js`, `tests/radio-core-pure.test.mjs`;
ADR 0158 "Testing").

`lxsrs_v2` and the two scripts that wrote these files (`make-fixtures.py`, `make-voice-processor-fixture.py`)
were removed on 2026-12-05. To regenerate the fixtures, check them out from commit `e6a725b3`, the last one that
has them:

```bash
git worktree add /tmp/lxsrs e6a725b3 && cd /tmp/lxsrs && python3 crc-desktop/tests/fixtures/srs/make-fixtures.py
```
