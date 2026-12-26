"""The Facility file of an ACC of several sectors, and the SOT's frequency records that go with it: written, never edited."""

import json

OWNER = "LTAA"
KEPT_KEYS = ("LTAA/CTR", "LTAA/CTR-VHF")  # the pair the pickup sector keeps from the days of one Center


def _keys(position: str, frequencies: dict, pickup: str) -> list[str]:
    if position == pickup:
        return list(KEPT_KEYS)
    service = f"{OWNER}/{position.removeprefix(OWNER)}"
    return [service] + ([f"{service}-UHF"] if frequencies[position]["uhf"] else [])


def frequency_records(frequencies: dict, pickup: str) -> dict[str, float]:
    """The records to put, by key; the pickup sector's pair is stored already."""
    out = {}
    for position, f in frequencies.items():
        if position != pickup:
            for key in _keys(position, frequencies, pickup):
                out[key] = f["uhf"] if key.endswith("-UHF") else f["vhf"]
    return out


def facility_of(positions: list, combines: dict, frequencies: dict, pickup: str, radar_sites: list) -> dict:
    def each(value):
        return {p: value for p in positions}

    return {
        "facility": "ANKARA",
        "displayOrder": 2,
        "positions": positions,
        "positionRoles": each("CTR"),
        "sections": each(["inbound", "outbound", "transit"]),
        "create": positions,
        "file": positions,
        "fields": {},
        "transfers": [],
        "outbound": each({"released": True, "frequency": "contact"}),
        "inbound": each({"controlAt": "CHECK_IN"}),
        "consolidation": {},
        "combinesWith": combines,
        "positionClasses": each("CIVIL_ATC"),
        "positionLetters": {p: p.removeprefix(OWNER) for p in positions},
        "positionRadars": each([{"kind": "approach", "airport": "*"}, {"kind": "enroute"}]),
        "radarSites": radar_sites,
        "frequencyOwners": [OWNER],
        "positionServices": {p: _keys(p, frequencies, pickup) for p in positions},
        "modeCIntruder": {"baseAltitudeFt": 5000, "reference": "MSL", "highTerrainAglFt": 1500, "inhibitedPositions": []},
        "planFields": ["*"],
        "planPickup": pickup,
    }


def as_text(value: dict) -> str:
    """One line per key, and per Position inside one."""
    def line(v):
        return json.dumps(v, ensure_ascii=False)

    out = []
    for key, v in value.items():
        many = isinstance(v, dict) and len(v) > 4
        body = "{\n" + ",\n".join(f"    {line(k)}: {line(x)}" for k, x in v.items()) + "\n  }" if many else line(v)
        out.append(f"  {line(key)}: {body}")
    return "{\n" + ",\n".join(out) + "\n}\n"
