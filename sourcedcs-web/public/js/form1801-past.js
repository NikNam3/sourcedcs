/* The DD1801 form's past-departure check (DES-V26 section 3.2). crc-sync posts a filed IFR plan as a Strip from 45 min
   before its time; a plan whose DOF and departure time (Field 18, Field 13) have already passed at submit never posts,
   so SUBMIT warns on the page and files it only once the pilot confirms (or fixes DOF). A plan with no DOF is dated by
   crc-sync at the next occurrence of its time, so it is never past here. Classic script; also required by its test. */

/* 'DOF/YYMMDD HHMMZ' when the plan's DOF and time are before `nowMs`, else null. */
function fpl1801PastDeparture(otherInfo, depTime, nowMs) {
  var dof = /\bDOF\/(\d{2})(\d{2})(\d{2})\b/i.exec(String(otherInfo == null ? '' : otherInfo));
  var t = /^(\d{2}):?(\d{2})Z?$/i.exec(String(depTime == null ? '' : depTime).trim());
  if (!dof || !t) return null;
  var hh = parseInt(t[1], 10), mm = parseInt(t[2], 10);
  if (hh > 23 || mm > 59) return null;
  var at = Date.UTC(2000 + parseInt(dof[1], 10), parseInt(dof[2], 10) - 1, parseInt(dof[3], 10), hh, mm);
  if (!(at < nowMs)) return null;
  return 'DOF/' + dof[1] + dof[2] + dof[3] + ' ' + t[1] + t[2] + 'Z';
}

/* Whether SUBMIT may go on: true when the plan is not past, or the pilot confirms it. A past plan's warning stays on
   the page (`errEl`) either way until the next SUBMIT. */
function fpl1801ConfirmPastDeparture(data, errEl) {
  var past = fpl1801PastDeparture(data.otherInfo, data.depTime, Date.now());
  if (!past) return true;
  errEl.textContent = 'The departure ' + past + ' has already passed: this plan will not post to the Board. ' +
    'Fix DOF (Field 18) or the time (Field 13), or confirm to file it as it is.';
  errEl.style.display = '';
  return confirm('The departure ' + past + ' has already passed, so this plan will not post to the Board. File it anyway?');
}

if (typeof module !== 'undefined' && module.exports) module.exports = { fpl1801PastDeparture };
