'use strict';

// Requests, the pending transitions (docs/wip/DES-STATE-MODEL.md §5.4; STATE-MODEL-PLAN-S1 Task 9): everything
// another party proposes (handoff offer, release request, point-out, airspace participation, runway crossing, …) is
// one Request addressed to one Position. Pure: every function answers a new Request and never changes its input.
//
//   Request = { id, subjectId, fact | relation: { kind, id }, transition: { kind, args }, from, to, restrictions,
//               state: OPEN | STANDING_BY | GRANTED | GRANTED_WITH_RESTRICTIONS | REFUSED | WITHDRAWN | VOID,
//               basedOnVersion }
// A request carries exactly one of `fact` (a fact of the subject) or `relation` (questions.md Q23); its grant becomes a
// fact Input or a relation Input. The answers are 2-1-18's: APPROVED (grant), (restrictions) APPROVED, UNABLE, and
// STAND BY, "not an approval or denial" (the request stays open). The proposer may withdraw. A request turns VOID when
// the fact or relation it was based on moved on (voidIfMoved), with one exception: a stand-by carrying an expected
// delay (the release owner's `HOLD n`, Q12 b) holds the release itself, and the engine re-bases the request on the
// version that made (rebase), so the owner keeps the button. An unable changes only the request (H214). A grant may add
// args (REL V1210, Q12 a) but never change one the proposal set (BAD_ARGS), since its Input skips authority.

const { refuse } = require('./refusal.js');
const { checkArgs } = require('./fact-kit.js');

const STATES = Object.freeze(['OPEN', 'STANDING_BY', 'GRANTED', 'GRANTED_WITH_RESTRICTIONS', 'REFUSED', 'WITHDRAWN', 'VOID']);
const OPEN_STATES = Object.freeze(['OPEN', 'STANDING_BY']);
const ANSWERS = Object.freeze(['grant', 'grantWithRestrictions', 'standBy', 'unable', 'withdraw']);
const KEYS = Object.freeze(['id', 'subjectId', 'fact', 'relation', 'transition', 'from', 'to', 'restrictions', 'basedOnVersion']);
// A stand-by that carries an expected delay applies this kind of the request's fact (Q12 b: HOLD n on a release).
const STAND_BY_WITH_DELAY = Object.freeze({ clearance: 'holdRelease' });

const isText = (x) => typeof x === 'string' && x.length > 0;
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** @returns {boolean} true while the request waits for an answer (OPEN or STANDING_BY) */
function isOpen(req) {
  return OPEN_STATES.includes(req.state);
}

/**
 * Open a request. Bad arguments are programming errors (the engine builds requests) and throw.
 * @param {{ id, subjectId, fact?, relation?: { kind, id }, transition: { kind, args }, from, to,
 *           restrictions?: string|null, basedOnVersion: number }} spec
 * @returns {object} Request, state OPEN
 */
function openRequest(spec) {
  for (const k of Object.keys(spec)) if (!KEYS.includes(k)) throw new Error(`openRequest: unknown key ${k}`);
  const { id, subjectId, fact, relation, transition, from, to, restrictions = null, basedOnVersion } = spec;
  const where = `openRequest ${id}`;
  if (!isText(id)) throw new Error('openRequest: id must be a non-empty string');
  if (!isText(subjectId)) throw new Error(`${where}: subjectId must be a non-empty string`);
  if ((fact === undefined) === (relation === undefined)) throw new Error(`${where}: names exactly one of fact or relation`);
  if (fact !== undefined && !isText(fact)) throw new Error(`${where}: fact must be a non-empty string`);
  if (relation !== undefined && !(isPlain(relation) && isText(relation.kind) && isText(relation.id))) {
    throw new Error(`${where}: relation must be { kind, id }`);
  }
  if (!isPlain(transition) || !isText(transition.kind) || (transition.args !== undefined && !isPlain(transition.args))) {
    throw new Error(`${where}: transition must be { kind, args? }`);
  }
  if (!isText(from)) throw new Error(`${where}: from must be a Position, 'pilot' or 'system'`);
  if (!isText(to)) throw new Error(`${where}: to must be one Position`);
  if (restrictions !== null && !isText(restrictions)) throw new Error(`${where}: restrictions must be text or null`);
  if (!Number.isInteger(basedOnVersion) || basedOnVersion < 0) throw new Error(`${where}: basedOnVersion must be an integer >= 0`);
  const target = fact !== undefined ? { fact } : { relation: { kind: relation.kind, id: relation.id } };
  return { id, subjectId, ...target, transition: { kind: transition.kind, args: { ...(transition.args ?? {}) } }, from, to,
    restrictions, state: 'OPEN', basedOnVersion };
}

/** The Input a grant applies: the request's transition on its fact or relation, `args` merged over the proposal's. */
function grantInput(req, kind, args) {
  if (req.relation) return { source: 'grant', subjectId: req.subjectId, relation: req.relation.kind, relationId: req.relation.id, kind, args };
  return { source: 'grant', subjectId: req.subjectId, fact: req.fact, kind, args };
}

const closeAs = (req, state, extra = {}) => ({ ...req, ...extra, state });

/** BAD_ARGS when an answer's arg changes one the proposal set (a grant adds, it never rewrites the proposal). */
function rewrites(req, args) {
  const key = Object.keys(args).find(k => Object.hasOwn(req.transition.args, k)
    && JSON.stringify(args[k]) !== JSON.stringify(req.transition.args[k]));
  return key === undefined ? null : refuse('BAD_ARGS', { detail: `${key} was proposed; a grant does not change it` });
}
const answered = (request, apply = null, rebaseIt = false) => ({ request, apply, rebase: rebaseIt });

function grant(req, args) {
  if (Object.hasOwn(args, 'restrictions')) {
    return refuse('BAD_ARGS', { detail: 'restrictions are their own answer: grantWithRestrictions' });
  }
  const bad = rewrites(req, args);
  if (bad) return bad;
  return answered(closeAs(req, 'GRANTED'), grantInput(req, req.transition.kind, { ...req.transition.args, ...args }));
}

function grantWithRestrictions(req, args) {
  const r = args.restrictions;
  if (typeof r !== 'string' || !r.trim()) return refuse('BAD_ARGS', { detail: 'restrictions must be stated' });
  const bad = rewrites(req, args);
  if (bad) return bad;
  const request = closeAs(req, 'GRANTED_WITH_RESTRICTIONS', { restrictions: r });
  return answered(request, grantInput(req, req.transition.kind, { ...req.transition.args, ...args }));
}

function standBy(req, args) {
  const delayKind = req.fact !== undefined ? STAND_BY_WITH_DELAY[req.fact] : undefined;
  const bad = checkArgs(args, { optional: delayKind ? ['expectedDelay'] : [] });
  if (bad) return bad;
  const request = closeAs(req, 'STANDING_BY');
  if (args.expectedDelay === undefined) {
    if (req.state === 'STANDING_BY') return refuse('BAD_TRANSITION', { detail: 'already standing by' });
    return answered(request);
  }
  return answered(request, grantInput(req, delayKind, { expectedDelay: args.expectedDelay }), true);
}

function finalAnswer(state) {
  return (req, args) => checkArgs(args, {}) || answered(closeAs(req, state));
}

const BY_ANSWER = { grant, grantWithRestrictions, standBy, unable: finalAnswer('REFUSED'), withdraw: finalAnswer('WITHDRAWN') };

/**
 * Answer a request.
 * @param {object} req Request
 * @param {{ hat: string, answer: string, args?: object }} answer withdraw by the proposer (`from`), every other answer
 *        by the addressee (`to`)
 * @returns {{ request, apply: object|null, rebase: boolean } | { refusal }} `apply` the Input a grant (or a stand-by
 *          with an expected delay) applies, `rebase` true when the engine must re-base the request on the version that
 *          Input makes (rebase()). Refusals: UNKNOWN_KIND (no such answer), REQUEST_CLOSED (not OPEN/STANDING_BY),
 *          NOT_PROPOSER, NOT_ADDRESSEE, BAD_ARGS, BAD_TRANSITION (a plain stand-by while standing by).
 */
function answerRequest(req, { hat, answer, args = {} }) {
  if (!ANSWERS.includes(answer)) return refuse('UNKNOWN_KIND', { detail: `answer ${answer}` });
  if (!isOpen(req)) return refuse('REQUEST_CLOSED', { detail: `${req.id} is ${req.state}` });
  if (answer === 'withdraw') {
    if (hat !== req.from) return refuse('NOT_PROPOSER', { by: req.from });
  } else if (hat !== req.to) {
    return refuse('NOT_ADDRESSEE', { by: req.to });
  }
  if (!isPlain(args)) return refuse('BAD_ARGS', { detail: 'args is not an object' });
  return BY_ANSWER[answer](req, args);
}

/**
 * The answer a controller's typed entry of `kind` on `req`'s fact gives (questions.md Q12 a, b): the request's own kind
 * is its grant, the stand-by-with-delay kind of its fact (`HOLD n` on a release) its stand-by; anything else none.
 * @returns {'grant'|'standBy'|null}
 */
function answerFor(req, kind) {
  if (kind === req.transition.kind) return 'grant';
  if (req.fact !== undefined && STAND_BY_WITH_DELAY[req.fact] === kind) return 'standBy';
  return null;
}

/** @returns {object} the request VOID when it is open and its fact or relation is no longer at `basedOnVersion`, else itself */
function voidIfMoved(req, currentVersion) {
  return isOpen(req) && currentVersion !== req.basedOnVersion ? closeAs(req, 'VOID') : req;
}

/**
 * Re-base an open request on `version` (Q12 b: after its own stand-by with an expected delay moved the fact).
 * @throws on a closed request (a programming error)
 */
function rebase(req, version) {
  if (!isOpen(req)) throw new Error(`rebase ${req.id}: the request is closed (${req.state})`);
  if (!Number.isInteger(version) || version < 0) throw new Error(`rebase ${req.id}: version must be an integer >= 0`);
  return { ...req, basedOnVersion: version };
}

const SPLIT_ID = /^(.*?)(\d+)$/;

/**
 * Natural order of ids from ctx.nextId (ruling R4): the prefix as text, then the numeric suffix as a number, so
 * `r2` < `r10`; an id without a numeric suffix compares as text.
 * @returns {number} < 0, 0 or > 0
 */
function compareIds(a, b) {
  const ma = SPLIT_ID.exec(a);
  const mb = SPLIT_ID.exec(b);
  if (ma && mb) {
    if (ma[1] !== mb[1]) return ma[1] < mb[1] ? -1 : 1;
    const na = BigInt(ma[2]);
    const nb = BigInt(mb[2]);
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The strip's only button (DES §5.4): the oldest open request on `subjectId` addressed to `hat`, by opening order.
 * @returns {object|null} Request
 */
function oldestFor(world, subjectId, hat) {
  const mine = Object.values(world.requests).filter(r => r.subjectId === subjectId && r.to === hat && isOpen(r));
  mine.sort((a, b) => compareIds(a.id, b.id));
  return mine[0] ?? null;
}

module.exports = { KEYS, STATES, OPEN_STATES, ANSWERS, isOpen, openRequest, answerRequest, answerFor, voidIfMoved, rebase, compareIds, oldestFor };
