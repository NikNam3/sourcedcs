// How a record's facts read on a strip. Text only: no rule lives here.
const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16).replace(':', '');
const p3 = (n) => String(n).padStart(3, '0');
const end = (id) => (id ? id.split('/').pop() : '');
const WORDS = {
  CAF: 'cleared as filed', 'CLR ': 'cleared via a route', REL: 'released', 'HOLD ': 'hold the release, expect n minutes', V: 'release with a void time',
  'TX ': 'taxi via, HS runway to hold short', HS: 'hold short', LUAW: 'line up and wait', CTO: 'cleared for takeoff', CXT: 'cancel takeoff clearance', CONT: 'continue',
  L: 'cleared to land', TG: 'cleared touch-and-go', SG: 'cleared stop-and-go', LA: 'cleared low approach', OPT: 'cleared for the option', LND: 'landed', PRK: 'parked', AB: 'airborne', GA: 'go around', CL: 'closed traffic',
  PAT: 'enter the pattern', '#': 'sequence number', RC: 'radar contact', RTERM: 'radar service terminated', CI: 'on my frequency', PU: 'pick up',
  FC: 'contact, and offer the handoff', MON: 'monitor, and offer the handoff', HO: 'offer the handoff', PO: 'point out', DCT: 'direct', H: 'hold', CR: 'cross', RTE: 'route', FH: 'fly heading', TL: 'turn left heading', TR: 'turn right heading', RH: 'runway heading', RON: 'resume own navigation',
  ILS: 'ILS approach', PA: 'precision approach', SA: 'surveillance approach', VA: 'visual approach', CT: 'contact approach', TA: 'TACAN approach', CXA: 'cancel approach clearance', MA: 'missed approach', CO: 'climb out',
  OTP: 'VFR-on-top', CVIA: 'climb via', DVIA: 'descend via', PD: 'pilot discretion', CRZ: 'cruise', B: 'block', EXP: 'expect altitude', S: 'speed', RNS: 'resume normal speed',
  CXL: 'cancel IFR', INIT: 'reported initial', IFR: 'IFR', SVFR: 'special VFR', VFR: 'VFR', FF: 'flight following', RST: 'radar service terminated', ROS: 'remain outside and stand by', CLC: 'class C service', CLB: 'class B service',
  MINFUEL: 'minimum fuel', PAN: 'urgency', MAYDAY: 'distress', NORM: 'emergency over', UN: 'unable', SB: 'stand by', MT: 'MARSA terminated', MARSA: 'MARSA with', FORM: 'formation with', VS: 'visual separation from (T tower, P pilot)', FLW: 'follow',
  AUTO: 'automatic release', RQD: 'releases required', OPEN: 'runway open', CLSD: 'runway closed', WORKS: 'suspended, works', INSP: 'suspended, inspection',
};
const tipOf = (t) => WORDS[t] ?? WORDS[t.split(' ')[0]] ?? '';

const READ = {
  surface(f) {
    const { state, values: v } = f.facts.surface;
    const hs = (v.holdShort ?? []).map(end).join(' ');
    switch (state) {
      case 'TAXIING': return `TX ${(v.taxiRoute ?? []).join(' ')}${hs ? ` HS ${hs}` : ''}`;
      case 'HOLDING_SHORT': return `HS ${end(v.runwayEnd)}`;
      case 'LUAW': return `LUAW ${end(v.runwayEnd)}`;
      case 'CLEARED_FOR_TAKEOFF': return `CTO ${end(v.runwayEnd)}`;
      case 'CLEARED_TO_LAND': return `${{ FULL_STOP: 'L', TOUCH_AND_GO: 'TG', STOP_AND_GO: 'SG', LOW_APPROACH: 'LA', OPTION: 'OPT' }[v.landingType] ?? 'L'} ${end(v.runwayEnd)}`;
      case 'LANDED': return `LND ${end(v.runwayEnd)}`;
      case 'AIRBORNE': return v.continue ? `CONT ${end(v.runwayEnd)}` : '';
      default: return '';
    }
  },
  clearance(f) {
    const { state, values: v } = f.facts.clearance;
    const w = v.asFiled ? 'CAF' : 'CLR'; const vt = v.voidAt ? ` V${hhmm(v.voidAt)}` : '';
    return { NONE: '', CLEARED: w, HOLD_FOR_RELEASE: `${w} HFR${v.expectedDelay ? ` +${v.expectedDelay}` : ''}`, RELEASED: `${w} REL${v.releaseAt ? `@${hhmm(v.releaseAt)}` : ''}${vt}`, VOID_PASSED: `VOID${vt}` }[state];
  },
  vertical(f) {
    const { state, values: v } = f.facts.vertical;
    const a = v.alt === null ? '' : p3(v.alt);
    const main = { ASSIGNED: a, BLOCK: `${p3(v.lo ?? 0)}B${p3(v.hi ?? 0)}`, CRUISE: `CRZ ${a}`, CLIMB_VIA: `CVIA ${a}`, DESCEND_VIA: `DVIA ${a}`, VFR_ON_TOP: `OTP ${a}`, VFR_CLIMB_DESCENT: `VFR ${a}`, PILOT_DISCRETION: `PD ${a}` }[state].trim();
    return [main, ...v.crossings.map(c => `${c.fix} ${p3(c.alt)}${{ AT: '', AT_OR_ABOVE: 'A', AT_OR_BELOW: 'B' }[c.mode]}`), v.expectAlt ? `EXP ${p3(v.expectAlt)}` : ''].filter(Boolean).join(' ');
  },
  speed(f) { const v = f.facts.speed.values; return f.facts.speed.state === 'ASSIGNED' ? (v.kt ? `S${v.kt}${v.mod ?? ''}` : `M${String(v.mach).slice(2)}${v.mod ?? ''}`) : ''; },
  now(f) {   // what was said last, in front of the route
    const { state, values: v } = f.facts.lateral;
    const a = v.approach; const i = v.instruction ?? {};
    switch (state) {
      case 'DIRECT': return `DCT ${v.fix}`;
      case 'VECTORED': return v.heading === 'RH' ? 'RH' : v.heading === null ? '' : `${{ L: 'TL', LEFT: 'TL', R: 'TR', RIGHT: 'TR' }[i.turn] ?? 'FH'}${p3(v.heading)}`;
      case 'HOLDING': return `H ${v.hold.fix}${v.hold.dir ? ` ${v.hold.dir}` : ''}${v.hold.efc ? ` EFC ${hhmm(v.hold.efc)}` : ''}`;
      case 'APPROACH_CLEARED': return `${a.type} ${end(a.runwayEnd)}`;
      case 'MISSED_APPROACH': return `MA ${end(a?.runwayEnd)}`;
      case 'CLIMB_OUT': return `CO ${i.text ?? ''}`;
      case 'IN_AREA': return `IN ${v.area}`;
      default: return '';
    }
  },
  route(f) { const l = f.facts.lateral.values.route; const c = f.facts.clearance.values.route; return (l?.length ? l : Array.isArray(c) ? c : c ? [c] : []).join(' ') || f.filed?.route || ''; },
  dest(f) { return [f.filed?.departure, f.filed?.destination]; },
};

const TRIGGER = (t) => (t === null || t === undefined ? '' : typeof t === 'string' ? t.replace('_', ' ') : t.onFinalNm ? `${t.onFinalNm} FINAL` : t.atFix ? `@${t.atFix}` : t.atAltFt ? `@${p3(t.atAltFt / 100)}` : t.atTime ? `@${hhmm(t.atTime)}` : '');

/** The quiet line at the strip's end: only what is not the normal case. [{ t, cls, tip }] */
function marksOf(f, hat, view) {
  const out = []; const F = f.facts; const add = (t, cls = '', tip = '') => out.push({ t, cls, tip });
  if (F.emergency.state !== 'NORMAL') add({ MINIMUM_FUEL: 'MIN FUEL', URGENCY: 'PAN', DISTRESS: 'MAYDAY' }[F.emergency.state], F.emergency.state === 'MINIMUM_FUEL' ? 'attn' : 'bad');
  if (F.radarId.state === 'CONTACT_LOST') add('RADAR LOST', 'attn');
  if (F.frequency.state === 'LOST') add('NO COMMS', 'bad');
  const c = F.control;
  if (c.state === 'TRANSFER_AGREED') add(`${c.values.holder} ▸ ${c.values.receiving.position ?? c.values.receiving.outside}${c.values.trigger ? ` ${TRIGGER(c.values.trigger)}` : ''}`, '', 'control moves here');
  else if (c.state === 'NONE') add('NOBODY', 'attn', 'nobody holds control');
  else if (c.values.holder !== hat && !view.requests.some(r => r.subjectId === f.id && r.to === hat)) add(c.values.holder, '', 'holds control');
  for (const r of view.requests) if (r.subjectId === f.id && r.to !== hat) add(`${r.fact === 'control' ? '▸' : r.relation ? 'PO' : 'REL?'} ${r.to}${r.state === 'STANDING_BY' ? ' SB' : ''}`, '', r.fact === 'control' ? 'handoff offered, not accepted yet' : 'asked, not answered yet');
  if (F.frequency.state === 'SENT' && F.frequency.values.position !== hat) add(`FC ${F.frequency.values.position ?? F.frequency.values.outside}`, '', 'sent there, not called in yet');
  if (F.vfrService.state !== 'NONE' && F.vfrService.state !== 'TOWER') add({ FLIGHT_FOLLOWING: 'FF', CLASS_C: 'CLC', CLASS_B: 'CLB' }[F.vfrService.state]);
  if (F.pattern.state === 'GO_AROUND') add('GA'); else if (F.pattern.values.leg) add(F.pattern.values.leg);
  if (F.pattern.values.seq) add(`#${F.pattern.values.seq}`);
  for (const r of view.relations) {
    const other = r.parties.filter(p => p.flightId && p.flightId !== f.id).map(p => view.byId[p.flightId]?.callsign ?? '…');
    if (!r.parties.some(p => p.flightId === f.id)) continue;
    const to = r.parties.find(p => p.role === 'receiver')?.positionId;
    if (r.kind === 'pointOut') { if (r.state === 'APPROVED') add(`PO ${to}`); } else add(`${{ marsa: 'MARSA', visualSep: 'VS', formation: 'FORM', follow: 'FLW' }[r.kind] ?? r.kind} ${other.join(' ')}`);
  }
  return out;
}

const REQ = (r) => {
  if (r.fact === 'control') { const t = TRIGGER(r.transition.args.trigger); return { label: `${r.from} ▸`, tip: `handoff from ${r.from}${t ? `, control ${t.toLowerCase()}` : ''}` }; }
  if (r.fact === 'clearance') return { label: 'REL', tip: 'release request' };
  if (r.relation?.kind === 'pointOut') return { label: `PO ${r.from}`, tip: `point out from ${r.from}` };
  return { label: (r.transition?.kind ?? 'ok').toUpperCase(), tip: `from ${r.from}` };
};

function refusalText(r) {
  const who = r.by ?? (r.candidates ?? []).join(' or ');
  const t = {
    STALE_FACT: 'changed meanwhile, look again', NOT_WRITER: who ? `${who} may, not you` : 'not yours', NOBODY_HOLDS_CONTROL: 'nobody holds control: PU', OFFERED_ACCEPT_FIRST: `offered by ${r.by}: accept first`,
    RECEIVER_APPROVAL_NEEDED: `needs ${who}: add CW ${who}`, UNKNOWN_TOKEN: `not an entry: ${r.detail ?? ''}`, UNKNOWN_POSITION: `no such position: ${r.detail ?? ''}`, UNKNOWN_FIX: `no such fix: ${r.detail ?? ''}`, CHOOSE: 'which one?', NO_ROUTE: 'no handoff that way',
    LUAW_CONFLICT: 'traffic landing on that runway', LANDING_CONFLICT: 'traffic lined up on that runway', SECOND_LUAW: 'another aircraft is lined up', LOW_APPROACH_OVER_LUAW: 'traffic lined up on that runway', NOT_RELEASED: 'not released', SPEED_INSIDE_5NM: 'inside 5 miles final', SPEED_IN_HOLDING: 'in a hold',
    HOLD_NEEDS_EFC: 'needs EFC or NDE', OTP_CLASS_A: 'class A', OTP_NOT_IFR: 'not IFR', FREQ_CHANGE_RESTRICTED: 'no frequency change now', NOT_UNDOABLE: 'nothing left to undo', UNDO_SUPERSEDED: 'changed since, cannot undo', CALLSIGN_IN_USE: 'callsign in use', NO_CREATE_GRANT: 'this position makes no strips', RELEASE_NOT_STATED: 'state the release',
  }[r.refusal ?? r.code];
  return t ?? r.detail ?? r.refusal ?? r.code;
}
