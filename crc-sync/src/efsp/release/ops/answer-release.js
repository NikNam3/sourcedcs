'use strict';

// AnswerRelease (docs/adr/0174, DES-RELEASE-2 §3.4, §3.5; JO 7110.65 para 4-3-4 a-c, h): departure's answer on a request,
// RELEASED, RELEASE_TIME (a "not before") or HOLD (with the expected delay), each with an optional heading, altitude and
// void time. Only a release Position of the flight answers; the first answer wins (`baseRev`, STALE_REV), and departure
// may change it later on the same rev rule. The answer is written to the flight data (setDepartureRelease) and the
// heading and altitude to its clearance cells, so the tower's Strip shows them with no new field. A HOLD after a release
// marks the request `revoked` until the flight is released again.

const ANSWERS = { RELEASED: 'RELEASED', RELEASE_TIME: 'RELEASE_TIME', HOLD: 'HOLD_FOR_RELEASE' };
const STATE_OF = { RELEASED: 'RELEASED', RELEASE_TIME: 'RELEASE_TIME', HOLD: 'HOLD' };
const WAS_RELEASED = new Set(['RELEASED', 'RELEASE_TIME']);
const text = (v) => (v == null ? '' : String(v).trim());

module.exports = function answerRelease(ctx, { actingPositionId, baseRev, op, by }, { groundDepartureOf }) {
  const subject = { flightDataId: op.flightDataId || null };
  const request = op.flightDataId ? ctx.releaseStore.get(op.flightDataId) : null;
  if (!request) return { ok: false, reason: 'NOT_FOUND', detail: 'no release request for that flight', subject };
  Object.assign(subject, { airportIcao: request.airportIcao, runwayEnd: request.runwayEnd });
  const found = groundDepartureOf(ctx, op.flightDataId);
  const facilityId = ctx.facilityConfig.facilityOf(actingPositionId);
  const releasers = found ? ctx.releasePositions.releasePositionsOfStrip(found.facilityId, found.strip) : request.releasePositions;
  if (!ctx.releasePositions.isReleasePositionOf(releasers, facilityId, actingPositionId)) {
    return { ok: false, reason: 'NOT_RELEASE_POSITION', detail: `${actingPositionId} is not where ${request.airportIcao}'s departures are released`, subject };
  }
  if (baseRev !== request.rev) return { ok: false, reason: 'STALE_REV', detail: 'the request was answered or asked again meanwhile', subject };
  if (!ANSWERS[op.answer]) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'answer is RELEASED, RELEASE_TIME or HOLD', subject };
  if (op.answer === 'RELEASE_TIME' && text(op.releaseTimeUtc) === '') return { ok: false, reason: 'VALIDATION_ERROR', detail: 'a release time needs the time', subject };
  if (op.answer === 'HOLD' && text(op.voidTimeUtc) !== '') return { ok: false, reason: 'VALIDATION_ERROR', detail: 'a hold has no void time', subject };

  const answeredBy = { facilityId, positionId: actingPositionId };
  const written = ctx.flightDataStore.setDepartureRelease(op.flightDataId, {
    departureRelease: ANSWERS[op.answer],
    releaseTimeUtc: op.answer === 'RELEASE_TIME' ? op.releaseTimeUtc : null,
    voidTimeUtc: op.answer === 'HOLD' ? null : (text(op.voidTimeUtc) === '' ? null : op.voidTimeUtc),
    expectDelayMin: op.answer === 'HOLD' ? (op.expectDelayMin ?? null) : null,
    answeredBy,
  }, { by });
  if (!written.ok) return { ...written, subject };
  // The assigned heading and altitude go to the clearance cells (docs/adr/0058). A refusal here comes after the release
  // was written: partial, so what was written is saved and sent.
  for (const field of ['heading', 'altitude']) {
    if (text(op[field]) === '') continue;
    const w = ctx.flightDataStore.setClearance(op.flightDataId, field, { value: op[field] }, { by });
    if (!w.ok) return { ok: false, partial: true, reason: w.reason, detail: `${field}: ${w.detail}`, subject, flightDataChanged: [op.flightDataId] };
  }
  const a = ctx.flightDataStore.getFlightData(op.flightDataId).assigned;
  const answer = {
    departureRelease: a.departureRelease, releaseTimeUtc: a.releaseTimeUtc, voidTimeUtc: a.voidTimeUtc, expectDelayMin: a.expectDelayMin,
    heading: text(op.heading) || null, altitude: text(op.altitude) || null, by: answeredBy, at: ctx.clock.now(), standing: false,
  };
  const revoked = op.answer === 'HOLD' ? (WAS_RELEASED.has(request.state) || request.revoked) : false;
  const updated = ctx.releaseStore.answer(op.flightDataId, { state: STATE_OF[op.answer], answer, revoked });
  return { ok: true, request: updated, subject, flightDataChanged: [op.flightDataId] };
};
