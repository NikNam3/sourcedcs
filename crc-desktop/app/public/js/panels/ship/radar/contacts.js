'use strict';

// What a ship's antennas can meet, from her picture and the contacts this session is sent. Pure.
//   surfaceContacts(look, tracks)          the ships: her escorts and every other one
//   airContacts(look, tracks, speedOf)     the aircraft: her own by their side number, the others by nothing; and the ships
//     contact { id, dx, dy, courseDeg, kt, lenNm, db, farNm?, … }   NM from her; `db` how strong it comes back at 6 NM
//       ships     { name, isEscort }
//       aircraft  { altFt, a }   `a` the ship aircraft (ship-reads.js), null for a stranger
//   `speedOf(trackId)` knots over the ground from the track's history, or null

import { awayFrom, milesOf, wayOf } from './sea-plane.js';

const SAME_NM = 0.15;
const ANTENNA_FT = 130;
const WARSHIP = { lenNm: 0.09, db: 48 }, STRANGER = { lenNm: 0.15, db: 56 }, JET = { lenNm: 0.02, db: 66 };
/** A submarine gives nothing back. */
const isUnder = (type) => /SSN|SSBN|VIRGINIA|LOS ANGELES|KILO/i.test(type ?? '');
const horizonNm = (ft) => 1.23 * (Math.sqrt(ANTENNA_FT) + Math.sqrt(Math.max(0, ft)));

const escortsOf = ({ at, escorts }) => escorts.filter(e => e.at && !isUnder(e.type))
  .map(e => ({ id: `e:${e.id}`, name: e.id, isEscort: true, ...awayFrom(at, e.at), courseDeg: e.at.headingDeg, kt: e.at.kt, ...WARSHIP }));

export function surfaceContacts({ picture }, tracks) {
  if (!picture.at) return [];
  const escorts = escortsOf(picture), known = [{ dx: 0, dy: 0 }, ...escorts];
  const others = [...tracks].filter(([, t]) => t.domain === 'SEA').map(([id, t]) => ({ id: `t:${id}`, ...awayFrom(picture.at, t) }))
    .filter(c => !known.some(k => Math.hypot(k.dx - c.dx, k.dy - c.dy) < SAME_NM)).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  return [...escorts, ...others.map((c, i) => ({ ...c, name: String(i + 1).padStart(2, '0'), isEscort: false, courseDeg: null, kt: null, ...STRANGER }))];
}

export function airContacts(look, tracks, speedOf) {
  const { at } = look.picture;
  if (!at) return [];
  const own = look.aircraft.filter(a => a.seen).map(a => ({ id: `a:${a.id}`, a, ...wayOf(a.seen.bearingDeg, a.seen.rangeNm), altFt: a.seen.altFt, courseDeg: a.seen.headingDeg, kt: speedOf(a.unit) ?? a.seen.relKt }));
  const units = new Set(look.aircraft.map(a => String(a.unit)));
  const others = [...tracks].filter(([id, t]) => t.domain === 'AIR' && !units.has(String(id)))
    .map(([id, t]) => ({ id: `t:${id}`, a: null, ...awayFrom(at, t), altFt: t.altitude?.ft ?? null, courseDeg: null, kt: null }));
  const aircraft = [...own, ...others].map(c => ({ ...c, ...JET, farNm: horizonNm(c.altFt ?? 0) })).filter(c => milesOf(c) < c.farNm);
  return [...aircraft, ...surfaceContacts(look, tracks).map(c => ({ ...c, isShip: true }))];
}
