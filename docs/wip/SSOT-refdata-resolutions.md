# Reference-data disagreements: resolutions

Researched 2026-11-28. Nothing in the repo was edited.

**Sources used**
- pydcs, master @ `c6e16c862faf8063daff190a2495f3d3f60ad11e`: `dcs/terrain/{syria,persiangulf,caucasus}/airports.py` (`https://github.com/pydcs/dcs/blob/master/dcs/terrain/<theater>/airports.py`), `dcs/terrain/terrain.py`, `dcs/ships.py`.
- MOOSE, master @ `c335881b2dac23d87b2df0921c72e1c44da3f077`: `Moose Development/Moose/Utilities/Utils.lua`, `UTILS.GMTToLocalTimeDifference` (line 2067) and `DCSMAP` (line 70). URL: `https://github.com/FlightControl-Master/MOOSE/blob/master/Moose%20Development/Moose/Utilities/Utils.lua`
- OurAirports `airports.csv`, downloaded today from `https://davidmegginson.github.io/ourairports-data/airports.csv`. Its columns are `ident`, `icao_code` and `gps_code`. Airport pages are at `https://ourairports.com/airports/<ident>/`.
- Wikipedia infoboxes, cited per row.

**Background**
- **pydcs has no ICAO field.** `Airport` (terrain.py line 191) has `id`, `name`, `tacan`, `frequencies`, `unit_zones`, `civilian`, `slot_version` and `atc_radio`. `tacan` is `None` for the Syria fields. pydcs `name` is the internal DCS airbase name. No DCS-side source of ICAO codes turned up, so every ICAO below is a real-world code.
- **"OSnn" codes** (OS57, OS58, OS62, …) are not ICAO-assigned. They are DAFIF/FAA-style location identifiers, which OurAirports keeps as `ident`/`gps_code` with `icao_code` empty. The community uses them for Syrian military fields, and Wikipedia gives Khalkhalah's ICAO as OS69. If they are used, they should carry a "pseudo-ICAO" flag.
- **crc-sync matches names exactly.** It looks up `icao.json` by exact string (`crc-sync/src/grpc-client.js:636`: `this._icao[name] || this._icao[a.name]`, where `name = a.display_name || a.name`). A key that is not the DCS name never matches. The DCS-gRPC `display_name` could differ from the pydcs internal `name`. I could not check what DCS-gRPC actually returns for each field without a running server, so the pydcs name is the best proxy here.

---

## Task 1: DCS airdrome ids (miztoyaml `AIRDROME_IDS`) against pydcs

**Verdict:** the ids are wrong in all three theaters, not only PG 100+ and Caucasus 200+. In Syria only id 16 (Incirlik) matches pydcs. DCS ids are per theater and overlap: Syria, PG and Caucasus all reuse small integers (Syria 4 = An Nasiriyah, PG 4 = Al Dhafra AFB; Caucasus starts at 12). One int-keyed map across theaters therefore collides, and the key has to be `(theater, id)`. Raqqa and Qamishli are not DCS Syria airdromes at all.

### 1a. miztoyaml entries checked

| miztoyaml id | miztoyaml name | pydcs airdrome with that id | Correct pydcs id for the named field | Correct DCS name | Source | Confidence |
|---|---|---|---|---|---|---|
| 2 | Aleppo International | Adana Sakirpasa | 27 | Aleppo | pydcs syria | high |
| 4 | Bassel Al-Assad International | An Nasiriyah | 21 | Bassel Al-Assad | pydcs syria | high |
| 8 | Deir ez-Zor | Marj as Sultan South | 42 | Deir ez-Zor | pydcs syria | high |
| 11 | Damascus International | Gaziantep | 7 | Damascus | pydcs syria | high |
| 12 | Abu ad-Duhur | H4 | 1 | Abu al-Duhur | pydcs syria | high |
| 13 | Khalkhalah | Haifa | 18 | Khalkhalah | pydcs syria | high |
| 14 | Beirut-Rafic Hariri International | Hama | 6 | Beirut-Rafic Hariri | pydcs syria | high |
| 15 | Rayak | Hatay | 32 | Rayak | pydcs syria | high |
| 16 | Incirlik AB | Incirlik | 16 (only correct id) | Incirlik | pydcs syria | high |
| 17 | Adana Sakirpasa | Jirah | 2 | Adana Sakirpasa | pydcs syria | high |
| 20 | Palmyra | Kiryat Shmona | 28 | Palmyra | pydcs syria | high |
| 21 | Raqqa | Bassel Al-Assad | none: not a DCS airdrome | — (drop it) | pydcs syria (no Raqqa class) | high |
| 22 | Tabqa | Marj as Sultan North | 37 | Tabqa | pydcs syria | high |
| 24 | Hama | Megiddo | 14 | Hama | pydcs syria | high |
| 25 | Marj Ruhayyil | Mezzeh | 23 | Marj Ruhayyil | pydcs syria | high |
| 27 | Jirah | Aleppo | 17 | Jirah | pydcs syria | high |
| 29 | Kuweires | Qabr as Sitt | 31 | Kuweires | pydcs syria | high |
| 34 | Hatay | Rosh Pina | 15 | Hatay | pydcs syria | high |
| 35 | Adiyaman | Sayqal | 219 | Adiyaman | pydcs syria | high |
| 36 | Gaziantep | Shayrat | 11 | Gaziantep | pydcs syria | high |
| 40 | Qamishli | Wujah Al Hajar | none: not a DCS airdrome | — (drop it) | pydcs syria (no Qamishli class) | high |
| 100 | Al Dhafra AB | (no PG id 100; PG ids are 1–29) | 4 | Al Dhafra AFB | pydcs persiangulf | high |
| 104 | Al Minhad AB | none | 12 | Al Minhad AFB | pydcs persiangulf | high |
| 105 | Dubai International | none | 5 | Dubai Intl | pydcs persiangulf | high |
| 109 | Fujairah International | none | 7 | Fujairah Intl | pydcs persiangulf | high |
| 113 | Bandar Abbas International | none | 2 | Bandar Abbas Intl | pydcs persiangulf | high |
| 200 | Batumi | (no Caucasus id 200; Caucasus ids are 12–32) | 22 | Batumi | pydcs caucasus | high |
| 201 | Kutaisi | none | 25 | Kutaisi | pydcs caucasus | high |
| 203 | Sochi | none | 18 | Sochi-Adler | pydcs caucasus | high |

The ICAO values inside miztoyaml that are themselves wrong (rows 1a: Adana, Gaziantep, Adiyaman, Rayak, Tabqa, Raqqa, Bassel, Khalkhalah, Hama, Hatay, Qamishli, Batumi) are covered in Task 2.

### 1b. Full pydcs airdrome lists (id: name)

**Syria** (226 entries; ids 43 and 78 are unused). The real airfields:
1 Abu al-Duhur, 2 Adana Sakirpasa, 3 Al Qusayr, 4 An Nasiriyah, 5 Tha'lah, 6 Beirut-Rafic Hariri, 7 Damascus, 8 Marj as Sultan South, 9 Al-Dumayr, 10 Eyn Shemer, 11 Gaziantep, 12 H4, 13 Haifa, 14 Hama, 15 Hatay, 16 Incirlik, 17 Jirah, 18 Khalkhalah, 19 King Hussein Air College, 20 Kiryat Shmona, 21 Bassel Al-Assad, 22 Marj as Sultan North, 23 Marj Ruhayyil, 24 Megiddo, 25 Mezzeh, 26 Minakh, 27 Aleppo, 28 Palmyra, 29 Qabr as Sitt, 30 Ramat David, 31 Kuweires, 32 Rayak, 33 Rene Mouawad, 34 Rosh Pina, 35 Sayqal, 36 Shayrat, 37 Tabqa, 38 Taftanaz, 39 Tiyas, 40 Wujah Al Hajar, 41 Gazipasa, 42 Deir ez-Zor, 44 Akrotiri, 45 Kingsfield, 46 Paphos, 47 Larnaca, 48 Lakatamia, 49 Ercan, 50 Gecitkale, 51 Pinarbashi, 52 Naqoura, 53 H3, 54 H3 Northwest, 55 H3 Southwest, 56 Zarqa, 57 Ruwayshid, 58 Sanliurfa, 59 Kharab Ishk, 60 Tal Siman, 61 H4 Emergency, 62 Nevatim, 63 At Tanf, 64 Prince Hassan, 65 King Abdullah II, 66 Herzliya, 67 Marka, 68 Muwaffaq Salti, 75 Kahramanmaras, 81 Hatzerim, 88 Kedem, 90 Chukurova, 91 Teyman, 216 Gulechoba, 217 Diyarbakir, 218 Konya, 219 Adiyaman, 220 Tel Nof, 221 Ben Gurion, 222 Hatzor, 223 Palmachim, 224 Sanliurfa Heliport, 225 T2, 226 T3.

The rest of the Syria ids are helipads and oil platforms: 69–74 HC01–06, 76/77 HI08/HI09, 79–80, 82–87, 89, 92–215 (HIxx, HSxx, HMedxx, H_med_orig_xx, HStadxx, HLxx, HOilxx, HTxx, HJxx). The exact list is in pydcs `syria/airports.py`.

**PersianGulf** (1–29): 1 Abu Musa Island, 2 Bandar Abbas Intl, 3 Bandar Lengeh, 4 Al Dhafra AFB, 5 Dubai Intl, 6 Al Maktoum Intl, 7 Fujairah Intl, 8 Tunb Island AFB, 9 Havadarya, 10 Khasab, 11 Lar, 12 Al Minhad AFB, 13 Qeshm Island, 14 Sharjah Intl, 15 Sirri Island, 16 Tunb Kochak, 17 Sir Abu Nuayr, 18 Kerman, 19 Shiraz Intl, 20 Sas Al Nakheel, 21 Bandar-e-Jask, 22 Abu Dhabi Intl, 23 Al-Bateen, 24 Kish Intl, 25 Al Ain Intl, 26 Lavan Island, 27 Jiroft, 28 Ras Al Khaimah Intl, 29 Liwa AFB.

**Caucasus** (12–32): 12 Anapa-Vityazevo, 13 Krasnodar-Center, 14 Novorossiysk, 15 Krymsk, 16 Maykop-Khanskaya, 17 Gelendzhik, 18 Sochi-Adler, 19 Krasnodar-Pashkovsky, 20 Sukhumi-Babushara, 21 Gudauta, 22 Batumi, 23 Senaki-Kolkhi, 24 Kobuleti, 25 Kutaisi, 26 Mineralnye Vody, 27 Nalchik, 28 Mozdok, 29 Tbilisi-Lochini, 30 Soganlug, 31 Vaziani, 32 Beslan.

I did not confirm whether DCS ever renumbered these ids between versions; pydcs master is the current export. I did not fetch the other theaters (Nevada, Normandy, Channel, Marianas, Falklands, Sinai, Kola, Afghanistan, Iraq, GermanyCW). They are in the same pydcs path if the merged folder needs them.

### 1c. `CVN_NAMES` (keyed by DCS unit type, `build_doc.py:24` `CVN_NAMES.get(c.type, c.type)`)

| key | miztoyaml | pydcs ship type (id → name) | Correct | Source | Confidence |
|---|---|---|---|---|---|
| CVN_71/72/73/75 | USS … | CVN_71 "CVN-71 Theodore Roosevelt", CVN_72 Abraham Lincoln, CVN_73 George Washington, CVN_75 Harry S. Truman | keys OK | pydcs `dcs/ships.py` | high |
| CVN_74 | USS JOHN C. STENNIS | no `CVN_74` type. Stennis is type id **`Stennis`** ("CVN-74 John C. Stennis") | key should be `Stennis` | pydcs ships.py:400 | high |
| CVN_76, CVN_77 | Reagan, Bush | not DCS types | dead entries | pydcs ships.py | high |
| Kuznetsov | ADMIRAL KUZNETSOV | type ids are **`KUZNECOW`** and **`CV_1143_5`** (2017) | key wrong | pydcs ships.py:54, :189 | high |
| LHA_Tarawa | USS TARAWA | `LHA_Tarawa` | OK | pydcs | high |
| (missing) | — | `VINSON` (CVN-70 Carl Vinson), `Forrestal`, `hms_invincible`, `Essex` | add if carriers are named | pydcs | high |

---

## Task 2: ICAO where the copies disagree

| Airfield (DCS name) | miztoyaml | icao.json | Correct value | Source | Confidence |
|---|---|---|---|---|---|
| Bassel Al-Assad (= Latakia Intl) | OS78 | OSLK | **OSLK** (IATA LTK). OS78 exists nowhere | https://en.wikipedia.org/wiki/Latakia_International_Airport ; https://ourairports.com/airports/OSLK/ | high |
| Khalkhalah | OSLK | OSHL | **OS69** (pseudo-ICAO, no real ICAO). Both copies are wrong: OSLK is Latakia, and OSHL is not in OurAirports | https://en.wikipedia.org/wiki/Khalkhalah_Military_Airbase (ICAO = OS69); https://ourairports.com/airports/OS69/ | high (OS69 as pseudo-code) |
| Hatay | OSHL | LTDA | **LTDA** (IATA HTY) | https://en.wikipedia.org/wiki/Hatay_Airport ; OurAirports LTDA | high |
| Qamishli | OSQM | OSAQ | **OSKL** (IATA KAC). Both copies wrong. Not a DCS Syria airdrome, so it can be dropped | https://en.wikipedia.org/wiki/Qamishli_Airport ; https://ourairports.com/airports/OSKL/ | high |
| Batumi | UG24 | UGSB | **UGSB** (IATA BUS). UG24 is Tbilisi **Soganlug** | https://en.wikipedia.org/wiki/Batumi_International_Airport ; OurAirports UGSB, UG24 | high |
| Hama | OSHMH | (missing) | **OS58** (pseudo-ICAO, "Hamah Air Base"; no real ICAO) | https://ourairports.com/airports/OS58/ ; Wikipedia "Hama Air Base" (gives OS58, though in its IATA field) | medium-high |
| Adana Sakirpasa | LTAS | LTAF | **LTAF** (IATA ADA). LTAS is Zonguldak Çaycuma | OurAirports LTAF, LTAS | high |
| Gaziantep | LTAT | LTAJ | **LTAJ** (IATA GZT). LTAT is Malatya Erhaç | OurAirports LTAJ, LTAT | high |
| Adiyaman | LTAF | (missing) | **LTCP** (IATA ADF). LTAF is Adana | https://en.wikipedia.org/wiki/Adıyaman_Airport ; OurAirports LTCP | high |
| Rayak | OLLB | (missing) | **OLRA** | https://en.wikipedia.org/wiki/Rayak_Air_Base ; OurAirports OLRA | high |
| Abu al-Duhur | OSGH | (missing) | **OS57** (pseudo-ICAO). OSGH appears nowhere | https://ourairports.com/airports/OS57/ | medium-high |
| Raqqa | OSRK | — | not a DCS airfield; no code found | pydcs; OurAirports (nothing) | high (drop) |

### Fields in miztoyaml but missing from icao.json

| DCS name | Correct code | Real ICAO? | Source | Confidence |
|---|---|---|---|---|
| Hama | OS58 | no (pseudo) | OurAirports OS58 | medium-high |
| Marj Ruhayyil | OS63 | no (pseudo) | https://ourairports.com/airports/OS63/ | medium-high |
| Jirah | OS62 | no (pseudo) | https://ourairports.com/airports/OS62/ | medium-high |
| Kuweires | OS66 (OurAirports lists it as "Rasm Al-Abboud Air Base", the same field) | no: Wikipedia infobox gives ICAO "none" | https://en.wikipedia.org/wiki/Kuweires_Military_Airbase ; https://ourairports.com/airports/OS66/ | medium (I did not cross-check the name equivalence beyond OurAirports) |
| Tabqa | **none found** (OurAirports SY-0035 "Al Tabqah Airbase", closed, no code). miztoyaml's OSTR is invented | no | OurAirports SY-0035 | medium: unconfirmed, leave null |
| Rayak | OLRA | yes | Wikipedia / OurAirports | high |
| Abu al-Duhur | OS57 | no (pseudo) | OurAirports OS57 | medium-high |
| Adiyaman | LTCP | yes | OurAirports | high |

---

## Task 3: icao.json spot-check

### 3a. Wrong ICAO in icao.json

| icao.json key | icao.json | Correct | Source | Confidence |
|---|---|---|---|---|
| Khalkhalah | OSHL | OS69 (pseudo) | Wikipedia / OurAirports OS69 | high |
| Qamishli | OSAQ | OSKL (and not a DCS name) | Wikipedia / OurAirports | high |
| Tel Nof | LLTF | **LLEK** | https://en.wikipedia.org/wiki/Tel_Nof_Airbase ; OurAirports LLEK | high |
| Krasnodar-Center | URKK | **not URKK**: URKK is Krasnodar-**Pashkovsky** (intl). The Center military field (OurAirports RU-0090) has no published ICAO. "URKI" is sometimes quoted but I could not confirm it | OurAirports URKK, RU-0090 | high that URKK is wrong; replacement unconfirmed |
| Sirri Island | OIIS | **OIBS** (OIIS is Semnan) | OurAirports OIBS, OIIS | high |
| Abu Musa Island | OIAM | **OIBA** (OIAM is Mahshahr) | OurAirports OIBA, OIAM | high |
| Liwa | OMFA | **OMLW** (OMFA appears nowhere) | OurAirports AE-0128 (gps OMLW); Wikipedia "Al-Safran Air Base" ICAO = OMLW | high |
| Saint-Omer | LFQP | **LFQN** (Saint-Omer Wizernes; LFQP is Phalsbourg) | OurAirports LFQN, LFQP | high |
| Tinian International | PGTI | **PGWT** | OurAirports PGWT | high |
| Nicosia | LCNC | LCNC is the UNFICYP heliport; Wikipedia "Nicosia International Airport" also gives LCNC. DCS has no "Nicosia" airdrome (see 3b) | Wikipedia / OurAirports | medium |
| Mozdok | XRMM | Wikipedia gives **URMF**. OurAirports RU-0152 has no code. XRMM is unconfirmed | Wikipedia "Mozdok Air Base" | low-medium |
| Kobuleti | UG5X | OurAirports GE-0006 has no code; UG5X is not found anywhere | OurAirports | low: no real ICAO, keep or null |
| Senaki-Kolkhi | UGKS | OurAirports GE-0010 has no code; UGKS is unconfirmed | OurAirports | low |
| Gudauta | UGKG | OurAirports ident UG0U, gps **UGSG**; UGKG is unconfirmed | OurAirports UG0U | low-medium |
| Novorossiysk | URKN | not in OurAirports; unconfirmed | — | low |
| Maykop-Khanskaya | URKH | **URKH** confirmed | Wikipedia "Khanskaya (air base)" | high |
| McCarran International | KLAS | KLAS correct (now Harry Reid Intl) | OurAirports | high |
| Manston | EGMH | not in OurAirports as EGMH (Manston closed in 2014; EGMH was its code) | — | medium |

These were checked and are correct: LTAG, LTAF, LTAJ, LTDA, OSAP, OSDI, OLBA, LLRD, LLHA, OSPR, OSDZ, OSLK (as Bassel/Latakia), LCLK, LCPH, LCRA, UGSB, UGKO, UGTB, UGSS, URMN, URMO, URMM, URKA, URKG, URSS, OMDW, OMDB, OMAA, OMSJ, OMAM, OMDM, OMFJ, OMRK, OMAL, OOKB, OIKB, OIBL, OIKQ, OIBV, OISL, OIKP, OMAD, KLSV, KHND, KVGT, KINS, KBTY, KTPH, KTNX, EGMD, EGKB, EGKH, EGTO, LFAK, LFQT, LFOI, LFAT, PGUA, PGUM, PGRO, PGSN, EGYP, SFAL, LLOV, LLRM, LLNV, LLHB, HESH, HEAR.

### 3b. icao.json keys that are not DCS (pydcs) names: Syria, PG and Caucasus

Because the lookup is exact, these keys never match unless DCS-gRPC's `display_name` happens to equal them.

| Theater | Key that does not match | DCS name (pydcs) | Note |
|---|---|---|---|
| Syria | Incirlik AB, Adana, Damascus International, Beirut, Latakia | Incirlik, Adana Sakirpasa, Damascus, Beirut-Rafic Hariri, Bassel Al-Assad | harmless aliases; the matching key also exists |
| Syria | Qamishli, Nicosia | — | not DCS Syria airdromes |
| PG | Al Maktoum International, Dubai International / Dubai, Abu Dhabi International / Abu Dhabi, Sharjah, Al Dhafra, Al Minhad, Fujairah / Fujairah International, Ras Al Khaimah / Ras al-Khaimah, Al Ain, Bandar Abbas / Bandar Abbas International, Liwa, Al Bateen / Al Bateen Executive | Al Maktoum Intl, Dubai Intl, Abu Dhabi Intl, Sharjah Intl, Al Dhafra AFB, Al Minhad AFB, Fujairah Intl, Ras Al Khaimah Intl, Al Ain Intl, Bandar Abbas Intl, Liwa AFB, Al-Bateen | **No PG key with an "Intl"/"AFB" name matches pydcs.** Verify against a live DCS-gRPC `display_name` before concluding PG lookups fail |
| Caucasus | (none) | — | every key matches a pydcs name |

### 3c. DCS airdromes with no icao.json entry, and their codes

- **Syria, real ICAO:** Gazipasa LTFG, Ercan LCEN, Gecitkale LCGK, Kahramanmaras LTCN, Konya LTAN, Diyarbakir LTCC, Adiyaman LTCP, Ben Gurion LLBG, Hatzor LLHS, Palmachim LLPL, Herzliya LLHZ, Teyman LLBS, Rosh Pina LLIB, Megiddo LLMG, Kiryat Shmona LLKS, Eyn Shemer LLES, Rene Mouawad OLKA, Rayak OLRA, Marka OJAM, King Hussein Air College OJMF, Muwaffaq Salti OJMS, Prince Hassan OJHF, H4 OJHR, Kingsfield LCRE.
- **Syria, pseudo-ICAO:** Abu al-Duhur OS57, Hama OS58, Al-Dumayr OS61, Jirah OS62, Marj Ruhayyil OS63, An Nasiriyah OS64, Shayrat OS65, Kuweires OS66, Mezzeh OS67, Sayqal OS68, Al Qusayr OS70, Minakh OS71, Tiyas OS72, Zarqa OJ38.
- **Sanliurfa:** the DCS name is "Sanliurfa"; LTCS is the GAP airport. I did not confirm which of the two the DCS field models.
- **PG:** Kish Intl OIBK, Kerman OIKK, Shiraz Intl OISS, Jiroft OIKJ, Bandar-e-Jask OIZJ, Sas Al Nakheel OMNK, Sir Abu Nuayr OMSN. No code found for Tunb Island AFB or Tunb Kochak.
- **Caucasus:** Vaziani UG27 and Soganlug UG24 (both OurAirports idents), Krymsk (no ICAO; IATA NOI).

---

## Task 4: UTC offsets

DCS keeps a fixed offset per map with no DST. MOOSE `UTILS.GMTToLocalTimeDifference()` is the community source. The `DCSMAP` keys are the DCS theater names; Nevada is `NTTR="Nevada"` and Sinai is `"SinaiMap"`.

| Theater | theaters.json | miztoyaml `_THEATRE_OFFSET` | MOOSE value | Recommended | Confidence |
|---|---|---|---|---|---|
| Caucasus | 4 | 4 | 4 | 4 | high |
| PersianGulf | 4 | 4 | 4 | 4 | high |
| Nevada | -8 | -8 | -8 | -8 | high |
| **Normandy** | **0** | **1** | **0** (MOOSE's code comment says "Calais UTC+1 hour", but the code returns 0) | **0** | medium: MOOSE's code is 0 and a DCS forum reply says Normandy runs on Zulu, but I found no ED statement. miztoyaml's 1 contradicts MOOSE |
| TheChannel | 2 | (missing) | 2 ("This map currently needs +2") | 2 | high |
| Syria | 3 | 3 | 3 | 3 (squadron decision H11, keep) | high |
| MarianaIslands | 10 | 10 | 10 | 10 | high |
| MarianaIslandsWWII | 10 | (missing) | not in MOOSE: falls to `else`, logs an error and returns 0 | 10 is a guess; unconfirmed | low |
| Falklands | -3 | -3 | -3 | -3 | high |
| SinaiMap | 2 | 2 | 2 ("should be +3 (DCS bug?)") | 2 | high |
| Kola | 3 | (missing) | 3 (comment: "Currently map is +2 but should be +3") | 3 per MOOSE, though the comment suggests DCS itself may be +2 | medium |
| Afghanistan | 4.5 | (missing) | 4.5 | 4.5 | high |
| Iraq | 3 | (missing) | 3 | 3 | high |
| GermanyCW | 1 | (missing) | 1 | 1 | high |

Note that miztoyaml's table is `dict[str, int]`, which cannot hold Afghanistan's 4.5.

Normandy source: MOOSE Utils.lua lines 2077–2078. DCS forum Normandy search results include https://forum.dcs.world/topic/244112-time-utc-local-briefing-correct and https://forum.dcs.world/topic/233088-normandy-sunrise-amp-sunset-times (both returned 403 to my fetch; the snippets only).

---

## Not confirmed / open

- What DCS-gRPC `GetAirbases` returns as `display_name` for the PG fields. This decides whether the PG keys in icao.json ever match.
- Caucasus codes for Krasnodar-Center, Mozdok, Kobuleti, Senaki, Gudauta and Novorossiysk: none of them has a verifiable public ICAO.
- Tabqa has no code. Sanliurfa: LTCS vs the old city airport.
- Whether DCS airdrome ids are stable across DCS versions. pydcs regenerates them from DCS exports.
