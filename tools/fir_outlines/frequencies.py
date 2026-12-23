"""One VHF, and a UHF where there is one, for every sector Position. No two share one: crc-sync's relay joins the networks of
controllers who work the same frequency (docs/adr/0160)."""

from sectors import position_of

LOCAL_FROM_KHZ, LOCAL_STEP_KHZ = 133_000, 25
_LAYER_ORDER = "LMU"


def allot(sectors: dict, keep: dict[str, tuple[float, float]], taken: set[float]) -> dict[str, dict]:
    """`{ <Position>: { vhf, uhf | None, local } }`: every LOWER first, then MIDDLE, then UPPER, each the first free value of its
    own AIP list; without one a made-up VHF (`local`). `keep` are the (uhf, vhf) that stay, `taken` the other stations'."""
    used = set(taken) | {f for pair in keep.values() for f in pair}
    published = {f for layer in sectors.values() for f in layer.mhz}

    def first(values):
        found = next((f for f in values if f not in used), None)
        used.add(found)
        return found

    def local():
        khz = LOCAL_FROM_KHZ
        while khz / 1000 in used or khz / 1000 in published:
            khz += LOCAL_STEP_KHZ
        used.add(khz / 1000)
        return khz / 1000

    out = {}
    for number, tag in sorted(sectors, key=lambda s: (_LAYER_ORDER.index(s[1]), s[0])):
        position, mhz = position_of(number, tag), sectors[number, tag].mhz
        if position in keep:
            out[position] = {"vhf": keep[position][1], "uhf": keep[position][0], "local": False}
            continue
        vhf = first(f for f in mhz if f < 137)
        out[position] = {"vhf": vhf or local(), "uhf": first(f for f in mhz if f >= 225), "local": vhf is None}
    return out
