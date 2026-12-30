'use strict';

// The grammar of typed text (docs/wip/DES-STATE-MODEL.md §5.4, §5.7; H285). One sentence for everything, five rules:
//   1  a value alone is the instruction: `240`, `L090`, `S210`, `KEMER` (direct), `AP` (contact, with the handoff)
//   2  otherwise the verb, then its object: `C LTAG`, `T A 05`, `H KEMER`. A clearance for a runway always has its verb
//   3  `@` is where or when: `120 @KEMER`, `AP @KEMER`, `REL @1230`, `T @LTAG A`
//   4  `X` cancels what the word after it says: `X TO`, `X ILS`, `X FLW`
//   5  `E` is expect, `R` is report: `E 240`, `R KEMER`
// The words live in one module per fact (the registry below); this file finds the module. Typed text is upper-cased and
// split on white space, `X` and its word made one head (words.js), and the head goes to the one module whose anchored
// `tokens` claim it: none is UNKNOWN_TOKEN, several AMBIGUOUS_TOKEN with the candidates (never the first match). A head
// no token claims may be a name: the module whose `names` know it reads it behind its verb (`KEMER` as `DCT KEMER`); a
// name two of them know is CHOOSE with the typed-out forms. A verb wins over a name spelled like it.
// A place takes the words of the place facts, a ship aircraft those of its own (ADR 0220), a flight all others, so one word may mean a thing of each (`HFR`).
// A fact grammar's answer becomes `{ fact, kind, args }`; the relations module answers `{ relation, relationId?, kind,
// args }` and the answers module `{ answer, requestId }`, both passed on as they come.
// A trailing `CW <POS>…` ("coordinated with", DES §5.2 control) is split off before routing (STATE-MODEL-PLAN-S2 S9;
// questions.md Q6) only when every word after the last `CW` is a known Position, at least one (supervisor ruling): the
// answer then carries `attest`, the list, for the writer rules' approval check. Otherwise the text goes to the module
// untouched: a free-text remark holding "CW" stays text, and a kind without text refuses the extra words (BAD_ARGS).
// The client holds no rule: the grammar is the one entry path (DES §7).

const { refuse, isRefusal } = require('../refusal.js');
const { FLIGHT_FACTS, PLACE_FACTS, SHIP_AIRCRAFT_FACTS } = require('../facts/index.js');
const { CANCEL, headed } = require('./words.js');
const { recordOf } = require('../engine/world.js');

const MODULES = [
  require('./clearance.js'),
  require('./control.js'),
  require('./emergency.js'),
  require('./frequency.js'),
  require('./lateral.js'),
  require('./pattern.js'),
  require('./radar-id.js'),
  require('./rules.js'),
  require('./speed.js'),
  require('./surface.js'),
  require('./vertical.js'),
  require('./vfr-service.js'),
  require('./due-regard.js'),
  require('./airspace-entry.js'),
  require('./relations.js'),
  require('./answers.js'),
  require('./release-switch.js'),
  require('./runway-status.js'),
  require('./runway-use.js'),
  require('./par-approach.js'),
  require('./air-plan.js'),
  require('./landing-area.js'),
  require('./catapult.js'),
  require('./flying-case.js'),
  require('./delta.js'),
  require('./ship-numbers.js'),
  require('./ship-order.js'),
  require('./own-formations.js'),
  require('./deck.js').deckJets,
  require('./deck.js').deckCrew,
  require('./deck.js').deckFirst,
  require('./deck-lights.js'),
  require('./launch.js'),
  require('./recovery.js'),
  require('./ship-aircraft.js'),
  require('./tanker.js'),
];

const CW = 'CW';

/**
 * The typed words without a trailing `CW` group of known Positions, and the Positions it names.
 * @returns {{ words: string[], attest: string[]|null }} attest null when nothing was attested (the words as typed)
 */
function splitAttest(words, ctx) {
  const at = words.lastIndexOf(CW);
  const attest = at < 1 ? [] : words.slice(at + 1);
  if (attest.length === 0 || !attest.every(p => ctx.lookups.isPosition(p))) return { words, attest: null };
  return { words: words.slice(0, at), attest: [...new Set(attest)] };
}

/** A module's routing name: its fact, else its own name, else `relations` for the relations module. */
function nameOf(mod) {
  if (typeof mod.fact === 'string') return mod.fact;
  if (typeof mod.name === 'string') return mod.name;
  if (Array.isArray(mod.relations)) return 'relations';
  throw new Error('grammar router: a module with no fact, name or relations');
}

/** The kind of record a module's words are typed on: its fact's, else the one it names (`on`), else a flight. */
function kindOf({ fact = '', on = 'flight' }) {
  if (Object.hasOwn(PLACE_FACTS, fact)) return 'place';
  return Object.hasOwn(SHIP_AIRCRAFT_FACTS, fact) ? 'shipAircraft' : on;
}

/** A grammar module checked and compiled: `{ name, fact?, on, tokens, res, names?, parse }`. Throws on an unanchored token. */
function compile(mod) {
  const name = nameOf(mod);
  if (!Array.isArray(mod.tokens) || typeof mod.parse !== 'function') throw new Error(`grammar ${name}: needs tokens and parse`);
  for (const src of mod.tokens) {
    if (typeof src !== 'string' || !src.startsWith('^') || !src.endsWith('$')) throw new Error(`grammar ${name}: token ${src} is not anchored`);
  }
  return Object.freeze({ name, fact: mod.fact, on: kindNamed(kindOf(mod)),
    tokens: Object.freeze([...mod.tokens]), res: mod.tokens.map(s => new RegExp(s)), names: mod.names, parse: mod.parse });
}

const KINDS = Object.freeze(['flight', 'place', 'shipAircraft']);
function kindNamed(on) {
  if (!KINDS.includes(on)) throw new Error(`grammar router: no kind of record ${on}`);
  return on;
}

const escaped = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Typed text as the modules read it (M9): upper case, no empty words. */
const wordsOf = (text) => String(text ?? '').toUpperCase().trim().split(/\s+/).filter(Boolean);

/**
 * A router over `modules`.
 * @param {object[]} modules grammar modules ({ fact | name | relations, tokens, parse })
 * @param {string[]} [factNames] the facts tokensFor knows (a fact without a module has no tokens)
 */
function routerOf(modules, factNames = []) {
  const grammars = modules.map(compile);
  const seen = new Set();
  for (const g of grammars) {
    if (seen.has(g.name)) throw new Error(`grammar router: ${g.name} registered twice`);
    seen.add(g.name);
  }

  const claiming = (head, on) => grammars.filter(g => g.on === on && g.res.some(re => re.test(head)));

  /** The names of the modules whose tokens claim `head` (upper case) on a record of the kind `on`, sorted. */
  const claimsOf = (head, on = 'flight') => claiming(head, kindNamed(on)).map(g => g.name).sort();

  /** The modules that take `word` alone as a name of theirs; a word some token claims is no name. */
  const naming = (word, ctx) => (claiming(word, 'flight').length > 0 ? [] : grammars.filter(g => g.names?.knows(word, ctx)));

  /** The one module for `words`, and the words it reads: a bare name behind its verb. */
  function moduleOf(words, ctx) {
    const [head, ...rest] = words;
    const on = (ctx.world && recordOf(ctx.world, ctx.subjectId)?.kind) ?? 'flight';
    const claims = claiming(head, on);
    if (claims.length === 1) return { g: claims[0], words };
    if (claims.length > 1) return refuse('AMBIGUOUS_TOKEN', { detail: head, candidates: claims.map(g => g.name).sort() });
    const named = on === 'flight' ? naming(head, ctx) : [];
    if (named.length === 0) return refuse('UNKNOWN_TOKEN', { detail: head });
    if (named.length > 1) return refuse('CHOOSE', { detail: head, candidates: named.map(g => `${g.names.verb} ${head}`) });
    return { g: named[0], words: [named[0].names.verb, head, ...rest] };
  }

  /**
   * One command.
   * @param {string[]} typed its words (wordsOf), without the CW group
   * @param {string[]|null} attest the Positions of the CW group (splitAttest)
   * @param {object} ctx Ctx with subjectId (the strip's flight), hat, world and lookups
   * @returns {{ fact, kind, args } | { relation, relationId?, kind, args } | { answer, requestId } | object} or a refusal
   */
  function parseWords(typed, attest, ctx) {
    if (typed.length === 0) return refuse('BAD_ARGS', { detail: 'nothing typed' });
    if (typed.length === 1 && typed[0] === CANCEL) return refuse('BAD_ARGS', { detail: `${CANCEL} what` });
    const found = moduleOf(headed(typed), ctx);
    if (isRefusal(found)) return found;
    const { g, words } = found;
    const out = g.parse(words, ctx);
    if (isRefusal(out)) return out;
    const entry = g.fact === undefined ? out : { fact: g.fact, ...out };
    return attest === null ? entry : { ...entry, attest };
  }

  /** parseWords of `text` with its CW group. */
  function parseEntry(text, ctx) {
    const { words, attest } = splitAttest(wordsOf(text), ctx);
    return parseWords(words, attest, ctx);
  }

  const grammarOfFact = (fact) => grammars.find(x => x.fact === fact);

  /**
   * The token sources that route typed text to `fact` (DES §5.7); a known fact with no module has none.
   * @param {object} [ctx] with it, the names that can be listed are one more source (the hat's receivers)
   */
  function tokensFor(fact, ctx) {
    const g = grammarOfFact(fact);
    if (g) {
      const listed = (ctx && g.names?.listed?.(ctx)) ?? [];
      return listed.length > 0 ? [...g.tokens, `^(${listed.map(escaped).join('|')})$`] : [...g.tokens];
    }
    if (factNames.includes(fact)) return [];
    throw new Error(`tokensFor: unknown fact ${fact}`);
  }

  /** How `word`, a name `fact` knows, is typed: alone, or behind its verb where alone it means something else too. */
  function typedName(word, fact, ctx) {
    const named = naming(word, ctx);
    return named.length === 1 && named[0].fact === fact ? word : `${grammarOfFact(fact).names.verb} ${word}`;
  }

  return { parseEntry, parseWords, tokensFor, typedName, claimsOf,
    GRAMMARS: Object.freeze(grammars.map(({ name, on, tokens }) => Object.freeze({ name, on, tokens }))) };
}

const ROUTER = routerOf(MODULES, [...Object.keys(FLIGHT_FACTS), ...Object.keys(PLACE_FACTS), ...Object.keys(SHIP_AIRCRAFT_FACTS)]);

module.exports = { ...ROUTER, routerOf, splitAttest, wordsOf };
