'use strict';

// The grammar router (STATE-MODEL-PLAN-S1 Task 15; docs/wip/DES-STATE-MODEL.md §5.4, §5.7; ruling M9; questions.md
// Q31). GRAMMARS is the registry: one `require` per module, each task adds only its own line (ruling R2/R3).
// parseEntry upper-cases, trims and splits typed text on white space, then routes words[0] to the one module whose
// anchored `tokens` claim it: none is UNKNOWN_TOKEN, several is AMBIGUOUS_TOKEN with the candidates (never the first
// match). A fact grammar's answer becomes `{ fact, kind, args }`; the relations module answers `{ relation,
// relationId?, kind, args }` and the answers module `{ answer, requestId }`, both passed on as they come.

const { refuse, isRefusal } = require('../refusal.js');
const { FLIGHT_FACTS, PLACE_FACTS } = require('../facts/index.js');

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
  require('./relations.js'),
  require('./answers.js'),
];

/** A module's routing name: its fact, else its own name, else `relations` for the relations module. */
function nameOf(mod) {
  if (typeof mod.fact === 'string') return mod.fact;
  if (typeof mod.name === 'string') return mod.name;
  if (Array.isArray(mod.relations)) return 'relations';
  throw new Error('grammar router: a module with no fact, name or relations');
}

/** A grammar module checked and compiled: `{ name, fact?, tokens, res, parse }`. Throws on an unanchored token. */
function compile(mod) {
  const name = nameOf(mod);
  if (!Array.isArray(mod.tokens) || typeof mod.parse !== 'function') throw new Error(`grammar ${name}: needs tokens and parse`);
  for (const src of mod.tokens) {
    if (typeof src !== 'string' || !src.startsWith('^') || !src.endsWith('$')) throw new Error(`grammar ${name}: token ${src} is not anchored`);
  }
  return Object.freeze({ name, fact: mod.fact, tokens: Object.freeze([...mod.tokens]), res: mod.tokens.map(s => new RegExp(s)), parse: mod.parse });
}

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

  /** The names of the modules whose tokens claim `word` (upper case), sorted. */
  const claimsOf = (word) => grammars.filter(g => g.res.some(re => re.test(word))).map(g => g.name).sort();

  /**
   * @param {string} text what the controller typed
   * @param {object} ctx Ctx with subjectId (the strip's flight), hat, world and lookups
   * @returns {{ fact, kind, args } | { relation, relationId?, kind, args } | { answer, requestId } | object} or a refusal
   */
  function parseEntry(text, ctx) {
    const words = wordsOf(text);
    if (words.length === 0) return refuse('BAD_ARGS', { detail: 'nothing typed' });
    const claims = claimsOf(words[0]);
    if (claims.length === 0) return refuse('UNKNOWN_TOKEN', { detail: words[0] });
    if (claims.length > 1) return refuse('AMBIGUOUS_TOKEN', { detail: words[0], candidates: claims });
    const g = grammars.find(x => x.name === claims[0]);
    const out = g.parse(words, ctx);
    if (isRefusal(out) || g.fact === undefined) return out;
    return { fact: g.fact, ...out };
  }

  /** The token sources that route typed text to `fact` (DES §5.7); a known fact with no module has none. */
  function tokensFor(fact) {
    const g = grammars.find(x => x.fact === fact);
    if (g) return [...g.tokens];
    if (factNames.includes(fact)) return [];
    throw new Error(`tokensFor: unknown fact ${fact}`);
  }

  return { parseEntry, tokensFor, claimsOf, GRAMMARS: Object.freeze(grammars.map(({ name, tokens }) => Object.freeze({ name, tokens }))) };
}

const ROUTER = routerOf(MODULES, [...Object.keys(FLIGHT_FACTS), ...Object.keys(PLACE_FACTS)]);

module.exports = { ...ROUTER, routerOf };
