"""What each Center area of the Syria theater is made of (docs/wip/DES-OPENAIP.md, decisions H308).

Every FIR names its shape's source, its owner Position and its stack of classes, each with where it came from.
The order is the priority: where two shapes overlap, the earlier one keeps the overlap (the borders of two sources
never meet exactly). Nothing here is guessed silently: an assumed value says so in `note`, and a FIR whose class is
not known has `classes=None` and is reported as not importable until the human sets it.
"""

from dataclasses import dataclass, field

FL = "FL"
MSL = "MSL"

# The coast point of the Lebanon-Israel border (Ras Naqoura): north of it the sea is Beirut's, south of it Tel Aviv's.
LEBANON_ISRAEL_COAST_LAT = 33.0925
# Damascus FIR, AIP SY ENR 2.1: "...to 3438N 03557E; then to 3438N 03543E; then northwards along a line 12 NM from the
# coastline to 3555N 03540E".
DAMASCUS_SEA_SOUTH_LAT = 34 + 38 / 60
DAMASCUS_SEA_NM = 12
# Beirut FIR, AIP LB ENR 2.1 of 17 OCT 2013 (not republished since, ICAO MIDANPIRG 2024): a semicircular arc of 45 NM
# centred on the KAD VOR. Its position here is Beirut airport's reference point, which the VOR stands on.
BEIRUT_ARC_CENTRE = (33.8208, 35.4883)
BEIRUT_ARC_NM = 45


@dataclass(frozen=True)
class Band:
    floor: tuple[int, str] | None  # (value, unit) or None for the surface
    ceiling: tuple[int, str] | None  # None for unlimited
    airspace_class: str | None
    vfr_service: str | None = None


@dataclass(frozen=True)
class Fir:
    code: str  # the ICAO FIR code, the start of the area codes
    name: str
    position: str  # the one Position of its ACC (H308)
    facility: str
    openaip: str | None = None  # openAIP's area name, when the outline is openAIP's
    countries: tuple[str, ...] = ()  # Natural Earth ADMIN names whose land it is
    sea: str | None = None  # its sea, drawn by build.py: 'damascus-12nm', 'beirut-arc', 'south-of-lebanon', 'rest-east'
    classes: tuple[Band, ...] | None = None
    source: str = ""
    note: str = ""
    outline: str = ""  # the shape several entries share (an ACC's layers), the code when empty
    unit: str = ""  # what its areas are called, when not "<name> ACC"
    sectors: bool = False  # cut into the ACC's sectors (sectors.py), no area of its own

    @property
    def shape(self) -> str:
        return self.outline or self.code


def bands_e_c():
    """AIP Türkiye ENR 1.4: Ankara and Istanbul FIRs FL305-FL660 Class C; below, the squadron's Class E (H308)."""
    return (Band(None, (305, FL), "E"), Band((305, FL), (660, FL), "C"))


FIRS: tuple[Fir, ...] = (
    Fir("LTAA", "ANKARA", "", "ANKARA", openaip="LTAA ANKARA FIR", sectors=True),
    Fir("LTBB", "ISTANBUL", "", "ANKARA", openaip="ISTANBUL FIR (LTBB)", sectors=True),
    Fir("ERCAN", "ERCAN", "ERC", "ERCAN", openaip="ERCAN ADVISORY AIRSPACE",
        classes=(Band(None, None, None, "ADVISORY"),),
        source="openAIP ERCAN ADVISORY AIRSPACE (GND-FL999, unclassified)",
        note="the unit that works it today has it (H308): taken from the Nicosia FIR"),
    Fir("LGGG", "ATHENS", "ATH", "ATHENS", openaip="FIR LGGG",
        classes=(Band((195, FL), (660, FL), "C"),),
        source="openAIP FIR LGGG outline (GND-FL245, unclassified)",
        note="class assumed like Nicosia's (H309): C FL195-FL660, below Class G; the Hellenic AIP is not checked"),
    Fir("LCCC", "NICOSIA", "NIC", "NICOSIA", openaip="LCCC NICOSIA FIR", sea="rest-east",
        classes=(Band((195, FL), (660, FL), "C"),),
        source="openAIP LCCC NICOSIA FIR outline and NICOSIA CTA (FL195-FL660 C)",
        note="grown east over the sea openAIP's outline leaves between it and the coastal FIRs (H308, 3a); "
             "below FL195 openAIP has nothing, so it is Class G"),
    Fir("OSTT", "DAMASCUS", "DAM", "DAMASCUS", countries=("Syria",), sea="damascus-12nm",
        classes=(Band(None, (150, FL), "B"), Band((150, FL), None, "A")),
        source="AIP SY ENR 2.1 (28 OCT 2026): borders, 12 NM coastal line; A at FL150 and above, B below"),
    Fir("OLBB", "BEIRUT", "BEY", "BEIRUT", countries=("Lebanon",), sea="beirut-arc",
        classes=(Band(None, (200, FL), "C"), Band((200, FL), (460, FL), "A")),
        source="AIP LB ENR 2.1 (2013): borders, 45 NM arc around KAD; ENR 1.4: A FL200-FL460, C below"),
    Fir("LLLL", "TEL AVIV", "TLV", "TELAVIV", countries=("Israel", "Palestine"), sea="south-of-lebanon",
        classes=(Band(None, (150, FL), "C"), Band((150, FL), None, "A")),
        source="Natural Earth (Golan and the West Bank as administered, H308); sea out to Nicosia",
        note="classes assumed from the neighbours (H308): the current AIP is not online"),
    Fir("OJAC", "AMMAN", "AMM", "AMMAN", countries=("Jordan",),
        classes=(Band(None, (150, FL), "C"), Band((150, FL), None, "A")),
        source="Natural Earth borders (AIP JO: 'as published in ICAO regional plans'); ENR 3.1: A FL150 and above, C below"),
    Fir("ORBB", "BAGHDAD", "BAG", "BAGHDAD", countries=("Iraq",),
        classes=(Band(None, (150, FL), "C"), Band((150, FL), None, "A")),
        source="Natural Earth borders (the FIR is Iraq's sovereign airspace)",
        note="classes assumed from the neighbours (H308): ENR 2.1 not published"),
)

# Ankara ACC works both Turkish FIRs (AIP Türkiye ENR 2.1); its areas are its sectors' layers (sectors.py).
SECTOR_ACC = Fir("LTAA", "ANKARA ACC", "", "ANKARA", classes=bands_e_c(),
                 source="AIP Türkiye ENR 2.1 (6 AUG 2026), closed along openAIP's FIR outlines; classes ENR 1.4 (FL305-FL660 C) "
                        "and H308 (E below)")
# The sector a plan with no known field goes to; it keeps the frequencies Ankara Center had (LTAA/CTR, LTAA/CTR-VHF).
SECTOR_PICKUP, SECTOR_PICKUP_MHZ = "LTAA15L", (380.25, 119.425)
# Stations of the SOT whose frequency stands in the AIP's sector lists too: Beirut's and Incirlik approach's.
SECTOR_TAKEN_MHZ = frozenset({119.3, 362.3})
SECTOR_RADAR_SITES = (
    ("LTAA-1", "ANKARA SOUTH", 37.9, 32.5, 1100), ("LTAA-2", "ANKARA EAST", 38.1, 40.3, 700),
    ("LTAA-3", "ANKARA NORTH", 40.9, 34.8, 1200), ("LTBB-1", "ISTANBUL SOUTH", 37.2, 28.4, 700),
    ("LTBB-2", "ISTANBUL NORTH", 41.1, 28.6, 200),
)

# Our own areas inside a Center's lowest band, cut out of every area they reach into (DES-OPENAIP §3), by the Facility round
# them: the code production's airspace move gave each (codes.json of 2026-12-16), and its circle: lat, lon, NM.
EXCLUDES = {"ANKARA": (("ADANA-MTMA", 36.998889, 35.433056, 50), ("INCIRLIK-CTR", 37.003333, 35.425, 5))}

# Pieces of nobody's air, or cut-off bits of a FIR, smaller than this go to the neighbour they share most border with
# (the borders of two sources never meet exactly). Bigger nobody's pieces stay Class G: the Cairo FIR's sea (openAIP has
# no Egyptian Center airspace, H308 2a).
SLIVER_KM2 = 200.0
# A FIR's piece cut off from the rest of it, smaller than this, goes the same way: the sea off Tripoli between the
# Beirut arc and the Damascus line (361 km²) would otherwise be a lone bit of Nicosia.
DETACHED_KM2 = 1000.0
# The sea between Nicosia's openAIP outline and the coast. North of the Lebanon-Israel line it is Nicosia's, in this box; south
# of it Tel Aviv's, east of the line from Nicosia's south-east corner to the coast where Gaza meets Egypt. West of that line
# is the Cairo FIR.
LEVANT_SEA_LON = (33.5, 36.5)
LEVANT_SEA_NORTH_LAT = 37.0
NICOSIA_SOUTH_EAST = (31.8333, 33.9833)
GAZA_EGYPT_COAST = (31.3217, 34.2200)
# Gaps this narrow between two sources' borders are filled before the cut, then given to a neighbour (SLIVER_KM2).
GAP_NM = 5
# The SOT's limit on an outline (geometry.ts).
MAX_POINTS = 200
