'use strict';
/* The answers of the data modules, in the shapes sot-client gives
   (sot-client/README.md): a read {state, value, asOf, old}, a change
   {ok, result} or {ok, status, error}. Values are copies, so no caller can
   change what is stored. */

function ok(value) {
  return { state: 'OK', value: structuredClone(value), asOf: new Date().toISOString(), old: false };
}

function done(result) {
  return { ok: true, result: structuredClone(result) };
}

function refused(status, error) {
  return { ok: false, status, error };
}

module.exports = { ok, done, refused };
