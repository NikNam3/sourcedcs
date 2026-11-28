"""refdata — the shared reference data in <repo>/refdata (theaters, airfields, carriers, SAM, weapons).

Every file is read once and cached. A missing or unreadable file is an error naming its path, never an
empty table (docs/wip/DES-SSOT.md §4).
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path


class RefdataError(Exception):
    """A refdata file is missing or unreadable, or it does not know the thing asked for."""


def refdata_dir() -> Path:
    """`REFDATA_DIR` if set, else `<repo>/refdata`."""
    env = os.environ.get("REFDATA_DIR")
    if env:
        return Path(env).resolve()
    return Path(__file__).resolve().parent.parent.parent / "refdata"


@lru_cache(maxsize=None)
def _read(path: Path) -> dict:
    try:
        with path.open(encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, json.JSONDecodeError) as e:
        raise RefdataError(f"cannot read refdata file {path}: {e}") from e


def _load(relpath: str) -> dict:
    return _read(refdata_dir() / relpath)


# ── Theaters ──────────────────────────────────────────────────────────────────

def theater(name: str) -> dict:
    entry = _load("theaters.json")["theaters"].get(name)
    if entry is None:
        raise RefdataError(f"theater '{name}' not in refdata/theaters.json")
    return entry


def tm(name: str) -> dict:
    """The theater's Transverse Mercator constants {lon0, fe, fn, k0}."""
    p = theater(name).get("tm")
    if p is None:
        raise RefdataError(f"theater '{name}' has no tm (projection) in refdata/theaters.json")
    return p


def utc_offset_hours(name: str) -> float:
    return theater(name)["utcOffsetHours"]


# ── Airfields ─────────────────────────────────────────────────────────────────

@lru_cache(maxsize=None)
def _airfields_by_id(path: Path) -> dict[int, dict]:
    return {a["dcsId"]: a for a in _read(path)["airfields"] if a["dcsId"] is not None}


def _airfields_path(theatre: str) -> Path:
    theater(theatre)  # an unknown theater is an error, not "no airfields"
    return refdata_dir() / "airfields" / f"{theatre}.json"


def airfield(theatre: str, dcs_id: int) -> dict | None:
    """The refdata entry for DCS airdrome `dcs_id` in `theatre` (ids are per theater), or None."""
    return _airfields_by_id(_airfields_path(theatre)).get(dcs_id)


def airfield_icaos(theatre: str) -> frozenset[str]:
    """Every ICAO code of the theater's airfields (entries with icao null left out)."""
    return frozenset(a["icao"] for a in _read(_airfields_path(theatre))["airfields"] if a["icao"])


# ── Carriers ──────────────────────────────────────────────────────────────────

def carrier_name(dcs_type: str) -> str | None:
    entry = _load("carrier-types.json")["types"].get(dcs_type)
    return entry["name"] if entry else None


def carrier_types() -> frozenset[str]:
    """DCS ship types that are fixed-wing carriers."""
    return frozenset(_load("carrier-types.json")["types"])


# ── SAM and weapons ───────────────────────────────────────────────────────────

def sam_systems() -> list[dict]:
    """SAM systems in priority order (first detect match wins)."""
    return _load("sam-systems.json")["systems"]


def weapon_names() -> dict[str, str]:
    """DCS weapon CLSID → DCS display name."""
    return _load("weapons/clsid-names.json")["names"]


def weapon_short_codes() -> dict:
    """{byDcsName: {<weapon>: {cat, code|None}}, codes: {...}}."""
    return _load("weapons/short-codes.json")
