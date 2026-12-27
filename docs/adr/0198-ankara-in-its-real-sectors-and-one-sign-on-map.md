# 0198: Ankara in its real sectors, combined by holding several, and one sign-on map

**Status.** Accepted (2026-12-23, built on `full-firs`). Design `docs/superpowers/specs/2026-12-23-ankara-sectors-design.md`, research
`docs/wip/RESEARCH-ANKARA-SECTORS.md`. [FAA-DERIVED]: JO 7210.3 2-6-5 and 2-2-3 (positions are combined and split within a facility), JO 7110.65
2-1-17 (radio communications transfer). **Amends** [0110](0110-consolidation-means-the-next-controller-takes-the-hat.md) (the Center has no covering
order), [0172](0172-roles-in-the-facility-files-receivers-and-topology-on-the-wire.md) (`combinesWith`) and
[0185](0185-a-center-per-fir-from-openaip-and-the-aips.md) (Ankara is no longer one Position; Istanbul's FIR is Ankara ACC's).

## Context

One Position worked all of Turkey. Staffing it took every flight there off the automatic controller, and with it the new traffic: a route is only
drawn where automatic air is left at its ends. The real Ankara ACC works 21 sectors in height layers and combines them as the traffic allows.

## Decision

1. **A sector layer is a Position**: `S<number><layer>`, 48 of them, in the one Facility `ANKARA`; its airspace is an ordinary jurisdiction area. The dividing
   level belongs to the upper layer. Facility `ISTANBUL` is gone. The outlines come from the AIP (ENR 2.1) through `tools/fir_outlines/`.
2. **A combination is one controller holding several Positions**, nothing else: no new kind of record. A facility file may name `combinesWith`, which
   Position hangs together with which (5 NM of shared border at overlapping heights, or two layers of a sector on each other); what one controller holds there must
   be connected, or the sign-on is refused with `NOT_ADJACENT`. A file without the key has no such rule. The file's lists are written by the outline
   tool, and a test holds them against the areas.
3. **Handoffs go to the next airspace not worked by the sender's own controller**, looking ahead along the cleared climb. Inside a combination the strip
   goes along by itself, the frequency stays. After a split the flights are sent to their holder's frequency.
4. **A held Position can be asked for** (`efsp-position-draft`, `-ask`, `-answer`; frame `efsp-position-asks`): GIVE or KEEP, and what giving would cut off goes
   along. A connection lost for a moment ends nothing (10 s).
5. **One sign-on map** in the place of the scope while no Position is signed on, for every Facility. It replaces the checkbox list. The client draws the airspace
   and the airports the server names and holds no rule: what can be added or dropped is the server's answer to the draft.
6. **The traffic counts where people work**: while somebody works a sector named by `inside`, `flights` is the number in those sectors.

## Consequences

- A file, a stored strip or a script that names `CTR` or `IST` names nobody. The change goes in with no open strip and nobody on (`infra/RUNBOOK.md`, "Ankara's sectors").
- An automatic sector never talks to a player's flight; whoever works players across Turkey alone takes ALL SECTORS.
- Ten Positions have no VHF of their own in the AIP and got made-up ones, listed as `local` in `sot/tools/frequencies-ankara.json`.
- The wire changed (protocol 13).
- The dot of an aircraft on the Approach map holds one letter, so a sector's is `C` there; which sector it is stays in the label's handoff and point-out marks and on
  the strip (human, 2026-12-27).
