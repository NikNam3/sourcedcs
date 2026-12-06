'use strict';

// Runway tokens and the field of an entry (STATE-MODEL-PLAN-S1 Tasks 3 and 6; questions.md Q13; ADR 0172 §6: no
// default field). A runway token is a runway end name (`05`, `23L`) or a whole id (`LTAG/05`); the grammar makes it
// `<field>/<end>`. Which field:
//   hatField     the hat's single field (`fieldsOf(hat)`): two or more -> CHOOSE with the fields, none -> NOT_WRITER
//   entryField   the field of the subject's `surface.runwayEnd` when it has one (the field it is on or cleared for),
//                else hatField (Task 6's rule; the surface and pattern grammars)
// The runway end itself is checked by the transition (a runway end the lookups do not know is BAD_ARGS there).

const { refuse, isRefusal } = require('../refusal.js');
const { subjectFact } = require('../read-subject.js');

const END_RE = /^\d{2}[LRC]?$/;
const FULL_RE = /^[A-Z0-9]+\/\d{2}[LRC]?$/;

/** @returns {string|{ refusal }} the hat's one field */
function hatField(ctx) {
  const fields = ctx.hat ? ctx.lookups.fieldsOf(ctx.hat) : [];
  if (fields.length === 1) return fields[0];
  if (fields.length > 1) return refuse('CHOOSE', { detail: 'field', candidates: [...fields] });
  return refuse('NOT_WRITER', { detail: `${ctx.hat ?? 'no hat'} works no field` });
}

/** @returns {string|{ refusal }} the field of the subject's surface runway end, else the hat's one field */
function entryField(ctx) {
  const surface = subjectFact(ctx, 'surface');
  const end = surface && surface.values ? surface.values.runwayEnd : null;
  const field = typeof end === 'string' ? ctx.lookups.fieldOf(end) : null;
  return field || hatField(ctx);
}

/**
 * A runway token as a runway end id.
 * @param {string|undefined} word
 * @param {(ctx) => string|object} fieldRule hatField or entryField
 * @returns {string|{ refusal }} BAD_ARGS for a missing word or one that is not a runway; the field rule's refusal
 */
function runwayEnd(word, ctx, fieldRule) {
  if (word === undefined) return refuse('BAD_ARGS', { detail: 'missing runway' });
  if (FULL_RE.test(word)) return word;
  if (!END_RE.test(word)) return refuse('BAD_ARGS', { detail: `not a runway: ${word}` });
  const field = fieldRule(ctx);
  return isRefusal(field) ? field : `${field}/${word}`;
}

module.exports = { hatField, entryField, runwayEnd };
