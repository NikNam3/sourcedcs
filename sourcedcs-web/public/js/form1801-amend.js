/* ════════════════════════════════════════════════════════════
   form1801-amend.js — amend a filed DD 1801 (DES-V26 section 3)
   AMEND on one of the pilot's own plans loads it into the form;
   SUBMIT then sends PUT /api/fpl1801/:id, so the plan keeps its id.
   Depends on: /js/auth.js, /js/form1801.js (loaded first)
════════════════════════════════════════════════════════════ */

var fpl1801AmendingId = null;

/* Form field id -> plan field. */
var FPL1801_AMEND_FIELDS = {
  fpl7: 'aircraftId', fpl8a: 'flightRules', fpl8b: 'typeOfFlight',
  fpl9n: 'numAircraft', fpl9t: 'aircraftType', fpl9w: 'wtc',
  fpl10a: 'equipment', fpl10b: 'transponder',
  fpl13a: 'depAerodrome', fpl13b: 'depTime',
  fpl15su: 'speedUnit', fpl15sv: 'speedValue', fpl15lu: 'levelUnit', fpl15lv: 'levelValue', fpl15r: 'route',
  fpl16a: 'destAerodrome', fpl16e: 'eet', fpl16alt1: 'altn1', fpl16alt2: 'altn2',
  fpl18: 'otherInfo',
  fpl19e: 'endurance', fpl19p: 'pob', fpl19c: 'pic',
};

function fpl1801IsOwnPlan(plan) {
  var user = getUser();
  return Boolean(user && plan.submittedBy && plan.submittedBy.sub === user.sub);
}

/* AMEND only on the pilot's own plan while it is still `submitted`: once crc-sync
   has activated, closed, cancelled or purged it, the plan is no longer the pilot's to change. */
function fpl1801AmendButtonHTML(plan) {
  if (!fpl1801IsOwnPlan(plan) || plan.status !== 'submitted') return '';
  return '<button class="btn btn-ghost" style="font-size:9px;padding:4px 10px" ' +
    'onclick="event.stopPropagation();fpl1801AmendPlan(' + plan.id + ')">AMEND</button>';
}

/* Loads the plan into the form and turns SUBMIT into AMEND FPL-<id>. A field the
   stored plan does not hold is emptied, so nothing of the form's last content stays. */
function fpl1801AmendPlan(id) {
  var plan = fpl1801AllPlans.find(function(p) { return p.id === id; });
  if (!plan) return;
  Object.keys(FPL1801_AMEND_FIELDS).forEach(function(fieldId) {
    var el = document.getElementById(fieldId);
    var value = plan[FPL1801_AMEND_FIELDS[fieldId]];
    if (el) el.value = value === undefined || value === null ? '' : String(value);
  });
  fpl1801AmendingId = id;
  fpl1801UpdateSpeedHint();
  fpl1801UpdateLevelHint();
  fpl1801UpdatePreview();
  fpl1801ShowAmendMode();
  var form = document.getElementById('fpl1801FormSection');
  if (form) form.scrollIntoView({ behavior: 'smooth' });
}

/* CANCEL AMEND: the fields AMEND loaded go back to the page's fresh form (its
   defaults, today's DOF), and SUBMIT files a new plan again. */
function fpl1801CancelAmend() {
  Object.keys(FPL1801_AMEND_FIELDS).forEach(function(fieldId) {
    var el = document.getElementById(fieldId);
    if (!el) return;
    if (el.tagName === 'SELECT') {
      var preset = Array.prototype.find.call(el.options, function(o) { return o.defaultSelected; });
      el.value = preset ? preset.value : (el.options[0] ? el.options[0].value : '');
    } else {
      el.value = el.defaultValue;
    }
  });
  fpl1801AutofillDof();
  fpl1801UpdateSpeedHint();
  fpl1801UpdateLevelHint();
  fpl1801UpdatePreview();
  fpl1801EndAmend();
}

/* Back to filing, the form left as it is (after an amend went through). */
function fpl1801EndAmend() {
  fpl1801AmendingId = null;
  fpl1801ShowAmendMode();
}

function fpl1801ShowAmendMode() {
  var btn = document.getElementById('fpl1801SubmitBtn');
  var cancel = document.getElementById('fpl1801AmendCancelBtn');
  var amending = fpl1801AmendingId !== null;
  if (btn) btn.textContent = amending ? 'AMEND FPL-' + fpl1801AmendingId : 'SUBMIT FLIGHT PLAN';
  if (cancel) cancel.style.display = amending ? '' : 'none';
}

/* Where SUBMIT sends the form, and what it says on success. */
function fpl1801SubmitTarget() {
  if (fpl1801AmendingId === null) {
    return { url: '/api/fpl1801', method: 'POST', busy: 'SUBMITTING...', done: 'submitted' };
  }
  return { url: '/api/fpl1801/' + fpl1801AmendingId, method: 'PUT', busy: 'AMENDING...', done: 'amended' };
}
