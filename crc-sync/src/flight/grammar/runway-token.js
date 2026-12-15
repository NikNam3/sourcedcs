'use strict';

// Runway tokens and the field of an entry (STATE-MODEL-PLAN-S1 Tasks 3 and 6; questions.md Q13; ADR 0172 §6: no
// default field). A runway token is a runway end name (`05`, `23L`) or a whole id (`LTAG/05`); the grammar makes it
// `<field>/<end>`. Which field:
//   hatField     the hat's single field (`fieldsOf(hat)`): two or more -> CHOOSE, none -> null
//   entryField   the field the subject is at on the ground (surface-field.js groundFieldOf: its end's, its
//                hold-short list's, its departure field; mid review R1 I2), else the field of its `surface.runwayEnd`
//                (the one it is cleared for), else hatField (Task 6's rule; the surface and pattern grammars)
//   fieldWord    a typed field word `@<field>` as words[1] (STATE-MODEL-PLAN-S2 questions.md Q5), on every kind that
//                takes `field` from entryField or hatField: it must be one of the hat's fields (else BAD_ARGS "not
//                your field") and must not contradict the field the flight is on (as entryField reads it, Q4 rule 3:
//                BAD_ARGS); it wins over the hat's field. W's `@<intersection>` is words[2], never words[1].
//   ownEnd       the one runway end the flight is already bound to: its `surface.runwayEnd`, else its approach's, else
//                the single end it holds short of on its taxi; a kind with a runway token takes it when none is typed
//                (`withOwnEnd`; STATE-MODEL-PLAN-S3 Task 2). Two or none: CHOOSE among the ends of the field, BAD_ARGS
//                "missing runway" when the world holds none
// A CHOOSE is answerable by typing (Q5): a field kind's candidates are field words (`@LTAG`, `@LTAN`), a bare runway
// token's the whole ids (`LTAG/05`, `LTAN/05`; ruling (lane A): a kind with a runway token takes no `@field`).
// A grammar never refuses on authority (ruling M10, H221; final review 1 #4): with no field a kind that only carries
// `field` leaves it out and the writer rules decide; a bare runway token with no field to make it whole is BAD_ARGS
// (type the whole id, `LTAG/05`). The runway end itself is checked by the transition (an unknown end is BAD_ARGS).

const { refuse, isRefusal } = require('../refusal.js');
const { subjectFact } = require('../read-subject.js');
const { groundFieldOf } = require('../facts/surface-field.js');

const END_RE = /^\d{2}[LRC]?$/;
const FULL_RE = /^[A-Z0-9]+\/\d{2}[LRC]?$/;
const FIELD_WORD_RE = /^@[A-Z0-9]+$/;

const asFieldWord = (field) => `@${field}`;
const hatFields = (ctx) => (ctx.hat ? ctx.lookups.fieldsOf(ctx.hat) : []);

/**
 * @param {object} ctx
 * @param {(field: string) => string} [spell] how a CHOOSE candidate is typed (a field word by default)
 * @returns {string|null|{ refusal }} the hat's one field, null when it works none, CHOOSE when several
 */
function hatField(ctx, spell = asFieldWord) {
  const fields = hatFields(ctx);
  if (fields.length === 1) return fields[0];
  if (fields.length > 1) return refuse('CHOOSE', { detail: 'field', candidates: fields.map(spell) });
  return null;
}

/** The field the subject is at on the ground (surface-field.js groundFieldOf), else its surface runway end's, or null. */
function ownField(ctx) {
  const ground = groundFieldOf(ctx.world, ctx.subjectId, ctx.lookups);
  if (ground !== null) return ground;
  const surface = subjectFact(ctx, 'surface');
  const end = surface && surface.values ? surface.values.runwayEnd : null;
  return (typeof end === 'string' ? ctx.lookups.fieldOf(end) : null) || null;
}

/**
 * The typed field word of a kind (see the head of this file).
 * @param {string[]} words the kind's words, words[0] its token
 * @returns {{ words: string[], field: string|null }|{ refusal }} the words without the field word and the typed field
 *          (null: none typed), or BAD_ARGS
 */
function fieldWord(words, ctx) {
  const w = words[1];
  if (typeof w !== 'string' || !FIELD_WORD_RE.test(w)) return { words, field: null };
  const field = w.slice(1);
  if (!hatFields(ctx).includes(field)) return refuse('BAD_ARGS', { detail: `${w}: not your field` });
  const own = ownField(ctx);
  if (own !== null && own !== field) return refuse('BAD_ARGS', { detail: `${w}: the flight is at ${own} (S11)` });
  return { words: [words[0], ...words.slice(2)], field };
}

/**
 * Add the field to a kind's args: `{ kind, args: { ...args, field } }`, the args alone when there is none (M10), or
 * the field rule's CHOOSE.
 */
function withFieldArg(entry, field) {
  if (isRefusal(field)) return field;
  return field === null ? entry : { kind: entry.kind, args: { ...entry.args, field } };
}

/** @returns {string|null|{ refusal }} the field of the subject's surface runway end, else the hat's one field */
function entryField(ctx, spell = asFieldWord) {
  return ownField(ctx) || hatField(ctx, spell);
}

/** @returns {string|null} the runway end the subject is bound to (see the head of this file) */
function ownEnd(ctx) {
  const surface = subjectFact(ctx, 'surface')?.values ?? {};
  if (typeof surface.runwayEnd === 'string') return surface.runwayEnd;
  const approach = subjectFact(ctx, 'lateral')?.values?.approach;
  if (approach && typeof approach.runwayEnd === 'string') return approach.runwayEnd;
  return Array.isArray(surface.holdShort) && surface.holdShort.length === 1 ? surface.holdShort[0] : null;
}

/**
 * The words of a kind with a runway token as words[1], the flight's own end put in when none was typed.
 * @param {string[]} words
 * @param {RegExp} [after] a word that may follow the runway: as words[1] it says the runway was left out
 */
function withOwnEnd(words, ctx, after) {
  if (words[1] !== undefined && !(after && after.test(words[1]))) return words;
  const end = ownEnd(ctx);
  return end === null ? words.slice(0, 1) : [words[0], end, ...words.slice(1)];
}

/** No runway typed and none of the flight's own: CHOOSE among the ends of the field (bare when it is one field). */
function chooseEnd(ctx, fieldRule) {
  const one = fieldRule(ctx);
  const fields = typeof one === 'string' ? [one] : hatFields(ctx);
  const ends = Object.values(ctx.world?.places ?? {}).filter(p => p.placeKind === 'runwayEnd' && fields.includes(ctx.lookups.fieldOf(p.id)))
    .map(p => (fields.length === 1 ? p.id.split('/').pop() : p.id)).sort();
  return ends.length > 0 ? refuse('CHOOSE', { detail: 'runway', candidates: ends }) : refuse('BAD_ARGS', { detail: 'missing runway' });
}

/**
 * A runway token as a runway end id.
 * @param {string|undefined} word
 * @param {(ctx) => string|object} fieldRule hatField or entryField
 * @returns {string|{ refusal }} BAD_ARGS for a word that is not a runway, CHOOSE for a missing one; the field rule's refusal
 */
function runwayEnd(word, ctx, fieldRule) {
  if (word === undefined) return chooseEnd(ctx, fieldRule);
  if (FULL_RE.test(word)) return word;
  if (!END_RE.test(word)) return refuse('BAD_ARGS', { detail: `not a runway: ${word}` });
  const field = fieldRule(ctx, (f) => `${f}/${word}`);
  if (isRefusal(field)) return field;
  return field === null ? refuse('BAD_ARGS', { detail: `runway ${word} needs a field: ${ctx.hat ?? 'no hat'} works none (type <field>/${word})` })
    : `${field}/${word}`;
}

/** A word shaped like a runway end (`05`) or a whole one (`LTAG/05`). */
const isRunwayWord = (word) => END_RE.test(word) || FULL_RE.test(word);

module.exports = { isRunwayWord, hatField, entryField, fieldWord, runwayEnd, ownEnd, withOwnEnd, withFieldArg };
