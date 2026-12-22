# 0195: One SRS connection per eleven radios

**Status.** Accepted (2026-12-22). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-22-center-overflights-design.md` §8
("CRC opens a second one") and the plan `docs/superpowers/plans/2026-12-22-second-srs-connection.md`, approved by the human on
2026-12-22 with two answers: a connection that drops does not stop transmitting, and further connections carry the same name
with a number. Built on branch `srs-second`. **Amends**
[0158](0158-the-radio-is-part-of-crc-desktop-position-radios-and-linked-frequencies.md) §2 (the eleven slots) and
[0160](0160-the-relay-is-crc-sync-and-overlapping-link-groups-merge-into-networks.md) §2 (channels per group) and §4 (the pool).

## Context

SRS gives a client eleven radios. A controller of several Positions listens on a UHF and a VHF frequency for each, beside the
guards and the intercom. The twelfth channel was refused: not tuned, not linked, never keyed. crc-sync also refused a link
group of more than eleven channels, and with it the session's whole list.

What the SRS server does (ciribob/DCS-SimpleRadioStandalone, commit `d01f540`; `UDPVoiceRouter.cs`, `ServerSync.cs`,
`PlayerRadioInfoBase.cs`):

- It sends a packet once to each other client tuned to one of its frequencies. It does not look at the sender's radios.
- It never sends a packet back to its sender. Another connection of the same person is another client.
- Intercom goes by the unit id in the packet.
- It has no limit per address.
- It echoes a voice greeting from a GUID it does not know, but does not store the address.
- It takes a client's name from every RADIO_UPDATE.

## Decision

1. **As many connections as needed**, `ceil(channels / 11)`, at most eight (88 channels) in CRC and in the relay each. One pool
   (`connection-pool.js`) and one SRS client (`srs-connection.js`) serve both. They are written in `crc-desktop/app/srs/` and
   copied to `crc-sync/src/radio/srs/` under the byte-equal test, with `rx-dedupe.js`. The relay's own pool is gone.
2. **A channel stays on its connection.** A new one fills the first with room. When fewer connections are enough, the last ones
   close, and their channels are tuned on the others first. The relay used to keep every connection that still had a channel.
3. **A transmission is one packet with every frequency, from one connection:** the first that is ready, for the whole
   transmission. If it drops, the next frame leaves on another. A packet per connection would be heard twice by a pilot
   tuned to both.
4. **No echo, no double.** A packet whose original GUID is any of ours is dropped. Of the rest, the first copy plays and lights
   every radio it matches, whichever connection heard it.
5. **What others see:** the further connections are named ` 2`, ` 3` after the first. Only the connection with the intercom
   radio reports the unit id, so a controller is once in the others' intercom picker. The first keeps one GUID per app run;
   a further one gets a new GUID each time it opens, since the server mixes up a client that comes back too fast.
6. **One connection down:** the others go on, and a transmission still goes out on every frequency. The panel's amber line says
   `not receiving <radios>: <reason>`.
7. **A new connection hears at once:** it greets the server again after the server's SYNC answer, not only 15 s later.
8. **A new name is a RADIO_UPDATE.** Staffing a Position no longer drops and remakes the SRS connection.
9. **crc-sync takes link groups of up to 88 channels**, what its pool can tune.

## Consequences

- The panel has no limit and no `no SRS slot` note. Past 88 channels the amber line names the radios that are not tuned.
- While one connection is down, a controller can transmit on a frequency on which they hear no answer. The amber line says so.
- The feed's wire is unchanged, so the protocol gate does not see that a new CRC needs the new crc-sync for groups of more than
  eleven channels. crc-sync is deployed first (`infra/RUNBOOK.md`, "More than eleven radios").
- The tests route in memory by the rules above (`crc-desktop/tests/helpers/srs-router.js`). That the squadron's server and stock
  clients do the same is checked by hand before the release.
