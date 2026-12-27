'use strict';

// What to try for a strip (STATE-MODEL-PLAN-S3 Task 3): the typed words of the grammar with this flight's own runway
// ends, fixes and receivers. index.js dry-runs each, so nothing here decides whether a word is allowed. What this file
// does decide is which words are worth offering: the engine takes an approach clearance or a hold for a parked flight
// (a controller may state them early), but nobody looks for them there, so the ground and the air have their own lists.
// A word left out here can still be typed.
//   Candidate = { text, open?, sample?, fact?, by?, whole? }
//     open    the controller types on after it; `sample` a whole entry that stands for it; with none, `fact` is what it
//             writes and `by` the fact whose writer may say it (the fact itself when left out)
//     whole   the same word with the runway's field (`ILS LTAN/05`), tried when the short one is not taken

const { GROUND } = require('../facts/surface-values.js');
const { ownEnd } = require('../grammar/runway-token.js');
const { routeWords, routeEnds } = require('../grammar/route-words.js');
const { typedName } = require('../grammar/index.js');
const { entriesOf, blockWord } = require('../airspace-reads.js');
const { destinationFieldOf } = require('../world-reads.js');
const LEGS = require('../facts/pattern-legs.js');
const { shipWords, catapultWords } = require('./ship-words.js');
const { shipAircraftWords, tankerWords } = require('./ship-aircraft-words.js');
const { WORDS: PAR_WORDS, CLEAR_WORDS: PAR_CLEAR_WORDS } = require('../grammar/par-approach.js');

/** Offered approaches: the common ones; every other type (TBL 2-3-12) is typed. */
const APPROACHES = ['ILS', 'TAC', 'VA', 'PA', 'SA', 'CT'];
// A runway end: its release switch, and the runway in use (grammar/runway-use.js) with the offered approaches. A runway:
// its status.
const PLACE_WORDS = {
  runwayEnd: ['HFR', 'X HFR', 'USE', ...APPROACHES.map(a => `USE ${a}`), 'ARR', ...APPROACHES.map(a => `ARR ${a}`), 'DEP', 'X USE'],
  runway: ['OPEN', 'CLSD', 'WORKS', 'INSP'],
};
/** How many of the nearest other flights the words that name a flight (VS, MARSA, FLW, FORM) offer whole. */
const NEARBY = 3;
const DAY_MIN = 24 * 60;

const closed = (...texts) => texts.map(text => ({ text }));
const open = (text, sample, fact, by = fact) => ({ text, open: true, ...(sample ? { sample } : { fact, by }) });

const WORDS_OF_SHIP = { ship: shipWords, catapult: catapultWords };

/** A place's words: a ship's and a catapult's their own (ship-words.js), else its kind's, and on an end with a PAR the approach values' (each typed with its number, ADR 0190). */
function placeWords(place, world, lookups) {
  const ofShip = WORDS_OF_SHIP[place.placeKind];
  if (ofShip) return ofShip(place, world, lookups);
  const par = Object.hasOwn(place.facts, 'parApproach')
    ? [...Object.values(PAR_WORDS).map(w => open(`${w} `, null, 'parApproach')), ...closed(...Object.values(PAR_CLEAR_WORDS))] : [];
  return [...closed(...(PLACE_WORDS[place.placeKind] ?? [])), ...par];
}

/** `hhmm` half an hour from now: a time no rule calls past. */
function soon(now) {
  const min = (Math.floor(now / 60_000) + 30) % DAY_MIN;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}`;
}

/**
 * The callsigns of the other ACTIVE flights with a track, nearest first, at most NEARBY: what VS, MARSA, FLW and FORM are
 * offered with. None while this flight has no track.
 */
function nearbyCallsigns(world, flight, lookups) {
  const here = lookups.track(flight.id);
  if (!here || !Number.isFinite(here.lat) || !Number.isFinite(here.lon)) return [];
  const cos = Math.cos(here.lat * Math.PI / 180);
  const away = (t) => Math.hypot(t.lat - here.lat, (t.lon - here.lon) * cos);
  return Object.values(world.flights)
    .filter(fl => fl.id !== flight.id && fl.life?.state === 'ACTIVE')
    .map(fl => ({ callsign: fl.callsign, t: lookups.track(fl.id) }))
    .filter(({ t }) => t && Number.isFinite(t.lat) && Number.isFinite(t.lon))
    .sort((a, b) => away(a.t) - away(b.t) || a.callsign.localeCompare(b.callsign))
    .slice(0, NEARBY).map(({ callsign }) => callsign);
}

/** The runway ends of the fields `hat` works, in id order. */
function endsOf(world, hat, lookups) {
  const fields = lookups.fieldsOf(hat) ?? [];
  return Object.values(world.places).filter(p => p.placeKind === 'runwayEnd' && fields.includes(lookups.fieldOf(p.id))).map(p => p.id).sort();
}

const endWord = (word) => (end) => ({ text: `${word} ${end.split('/').pop()}`, whole: `${word} ${end}` });

/** Everything the lists below read once. */
function factsOf(world, flight, hat, ctx) {
  const { lookups } = ctx;
  const own = ownEnd({ ...ctx, world, subjectId: flight.id });
  const surface = flight.facts.surface.values;
  const all = endsOf(world, hat, lookups);
  const holdShort = surface.holdShort ?? [];
  const plan = lookups.filedPlan(flight.id);
  const filed = typeof plan?.route === 'string' ? routeWords(plan.route.toUpperCase().split(/\s+/).filter(Boolean), routeEnds({ ...ctx, world, subjectId: flight.id })) : [];
  const routes = lookups.routes(hat, flight.id, destinationFieldOf(world, flight.id, lookups)) ?? [];
  return {
    ground: GROUND.includes(flight.facts.surface.state),
    ends: own ? [own] : (holdShort.length > 0 ? holdShort : all),
    all,
    approach: flight.facts.lateral.values.approach?.type ?? null,
    fixes: [...new Set([...(flight.facts.lateral.values.route ?? []), ...filed])].filter(x => lookups.isFix(x)),
    receivers: [...new Set(routes.map(r => r.to ?? r.outside).filter(Boolean))],
    named: (word, fact) => typedName(word, fact, { ...ctx, hat }),
    tracked: Boolean(lookups.track(flight.id)),
    nearby: nearbyCallsigns(world, flight, lookups),
    airspaces: { hot: lookups.hotAirspaces().map(id => lookups.airspace(id)), classB: lookups.classB(), ir: lookups.irRoutes() },
    now: ctx.now,
  };
}

/** The route word: a clearance while there is none, an amended route after it (4-2-5), whoever may write which. */
function routeWord(flight, options, fix) {
  const clears = flight.facts.clearance.state === 'NONE' && GROUND.includes(flight.facts.surface.state);
  const pick = !clears && options.lateral.writable ? ['VIA ', 'lateral'] : ['C VIA ', 'clearance'];
  return open(pick[0], fix && `${pick[0]}${fix}`, pick[1]);
}

/** On the ground the clearance, and with its release where the release is the clearance's (ADR 0191 §4; dry-run keeps them there). */
function clearanceWords(flight, f, options) {
  const t = soon(f.now);
  return [...(f.ground ? [...closed('C', 'C REL'), open('C REL VOID ', `C REL VOID ${t}`), open('C HFR ', 'C HFR 5M')] : []),
    routeWord(flight, options, f.fixes[0]),
    ...(f.ground ? [...closed('REL'), open('REL @', `REL @${t}`), open('VOID ', `VOID ${t}`), open('HFR ', 'HFR 5M')] : [])];
}

function groundWords(f) {
  return [open('T ', 'T A'), ...['HS', 'CR', 'W', 'TO'].flatMap(w => f.ends.map(endWord(w))), ...closed('HP', 'X HP', 'X TO'),
    ...(f.tracked ? [] : closed('AB')), ...closed('PRK')];
}

function airWords(f) {
  return [...['LD', 'TG', 'SG', 'LA', 'OPT', 'CONT'].flatMap(w => f.ends.map(endWord(w))), ...(f.tracked ? [] : closed('LND')),
    ...closed('GA', 'CL'), ...closed(...LEGS), open('#', '#2'), open('R ', 'R KEMER'), ...closed('R ESTABLISHED'),
    ...APPROACHES.flatMap(w => f.all.map(endWord(w))), ...closed(...(f.approach ? [`X ${f.approach}`] : []), 'MA', 'BD'), open('CO ', 'CO X'),
    ...closed(...f.fixes.map(x => f.named(x, 'lateral'))),
    open('H ', f.fixes[0] && `H ${f.fixes[0]} NDE`, 'lateral'), ...closed('RON'),
    ...closed('STAR', 'OTP'), open('PD ', 'PD 050'), open('CRZ ', 'CRZ 050'),
    open('S', 'S250'), open('M', 'M80'), ...closed('X S', 'RC', 'X RC', 'X IFR', 'INIT', 'SVFR', 'X SVFR', f.named('ADV', 'frequency'), 'MINFUEL')];
}

/** What is said on the ground too: the departure's heading and altitude, the handoff, the emergency, the answers. HO is for radar: on the ground the next one is contacted. */
const bothWords = (f) => [...(f.ground ? closed('SID') : []), open('E ', 'E 240'), ...closed('X E', 'RH'), open('H', 'H090'), open('L', 'L090'), open('R', 'R090'),
  ...f.receivers.flatMap(to => closed(f.named(to, 'frequency'), `MON ${to}`, ...(f.ground ? [] : [`HO ${to}`]))),
  ...closed('CI', 'PU', 'IFR', 'PAN', 'MAYDAY', 'X MINFUEL', 'X PAN', 'X MAYDAY', 'UN', 'SB')];

const VFR_SERVICE = ['FF', 'ROS'];
function serviceWords(flight) {
  const vfr = flight.facts.rules.state !== 'IFR';
  return closed(...(vfr ? [...VFR_SERVICE, 'X ALT'] : []), 'X FF', 'X ROS', ...(flight.aircraft.military && !GROUND.includes(flight.facts.surface.state) ? ['DUE'] : []), 'X DUE');
}

/**
 * ENT for the hot blocks, of several in one place each by its own, and for Class B; an IR route is typed behind the open word, for a
 * map may have many. X ENT for what the flight has.
 */
function entryWords(world, flight, { airspaces }) {
  const hot = airspaces.hot.flatMap(({ id, hot: blocks }) => (blocks.length > 1 ? blocks.map(b => `ENT ${id} ${blockWord(b)}`) : [`ENT ${id}`]));
  return [...closed(...hot, ...airspaces.classB.map(id => `ENT ${id}`), ...entriesOf(world, flight.id).map(e => `X ENT ${e.airspaceId}`)),
    ...(airspaces.ir.length > 0 ? [open('ENT ', `ENT ${airspaces.ir[0]}`)] : [])];
}

/** Those that fly in the formation this flight leads. */
const membersOf = (world, flight) => Object.values(world.relations).filter(r => r.kind === 'formation' && r.state === 'JOINED' && r.parties.some(p => p.role === 'lead' && p.flightId === flight.id))
  .flatMap(r => r.parties.filter(p => p.role === 'member')).map(p => world.flights[p.flightId]?.callsign).filter(Boolean);

/** The words that name another flight (open, and whole with the nearest callsigns) or an airspace; the end words of what stands. */
function relationWords(world, flight, f) {
  const named = (word, fact, by) => [open(`${word} `, f.nearby[0] && `${word} ${f.nearby[0]}`, fact, by), ...closed(...f.nearby.map(cs => `${word} ${cs}`))];
  const air = f.ground ? [] : [open('PO ', f.receivers[0] && `PO ${f.receivers[0]}`, 'pointOut', 'control'), ...named('VS', 'visualSep', 'control'),
    ...named('MARSA', 'marsa', 'control'), ...named('FLW', 'follow', 'pattern')];
  return [...air, ...named('FORM', 'formation', 'control'), ...closed('X MARSA', 'X VS', 'X FLW', ...membersOf(world, flight).map(cs => `X FORM ${cs}`)), ...entryWords(world, flight, f)];
}

/**
 * @param {object} world
 * @param {object} subject a flight, a place or a ship aircraft
 * @param {string} hat
 * @param {object} options options.js optionsFor of the same subject and hat
 * @param {object} ctx { now, lookups }
 * @returns {object[]} Candidate[] in the order they are offered
 */
function candidatesFor(world, subject, hat, options, ctx) {
  if (subject.kind === 'place') return placeWords(subject, world, ctx.lookups);
  if (subject.kind === 'shipAircraft') return shipAircraftWords(world, subject, ctx);
  const f = factsOf(world, subject, hat, ctx);
  return [...clearanceWords(subject, f, options), ...(f.ground ? groundWords(f) : airWords(f)), ...bothWords(f),
    ...serviceWords(subject), ...relationWords(world, subject, f), ...tankerWords(world, hat, ctx.lookups)];
}

module.exports = { candidatesFor };
