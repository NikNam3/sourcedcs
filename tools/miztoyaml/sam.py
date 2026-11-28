"""sam — SAM system definitions and unit-role classification."""

from __future__ import annotations

from dataclasses import dataclass

from .refdata import sam_systems


@dataclass(frozen=True)
class SamSystem:
    name: str
    short_name: str            # short NATO designation used as type key in YAML / refdata/sam-systems.json
    detect: tuple[str, ...]    # presence of any → system identified
    range_nm: int
    max_alt_ft: int
    launchers: tuple[str, ...] # unit types → aim point (launcher)
    radars: tuple[str, ...]    # unit types → aim point (radar)


# Priority-ordered (refdata/sam-systems.json): first match wins when classifying a group
SAM_SYSTEMS: tuple[SamSystem, ...] = tuple(
    SamSystem(
        name=s["name"],
        short_name=s["shortName"],
        detect=tuple(s["detect"]),
        range_nm=s["rangeNm"],
        max_alt_ft=s["maxAltFt"],
        launchers=tuple(s["launchers"]),
        radars=tuple(s["radars"]),
    )
    for s in sam_systems()
)

_SUPPORT_TYPES = (
    "ZIL-131", "ZiL-131", "GAZ-66", "Ural-375", "Ural-4320",
    "ATZ-10", "APA-80", "KUNG", "PBU", "Truck",
)


def _contains(unit_type: str, substrings: tuple[str, ...]) -> bool:
    t = unit_type.lower()
    return any(s.lower() in t for s in substrings)


def unit_role(unit_type: str) -> str | None:
    """'launcher' | 'radar' | 'support' | None"""
    if _contains(unit_type, _SUPPORT_TYPES):
        return 'support'
    for sys in SAM_SYSTEMS:
        if _contains(unit_type, sys.launchers):
            return 'launcher'
        if _contains(unit_type, sys.radars):
            return 'radar'
    return None


def identify_system(unit_types: list[str]) -> SamSystem | None:
    for sys in SAM_SYSTEMS:
        if any(_contains(ut, sys.detect) for ut in unit_types):
            return sys
    return None
