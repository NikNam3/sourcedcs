'use strict';
import { forceCaps } from '../../../force-caps.js';
import { formatZuluHhmm } from '../../../format.js';
import { cardTypeText, waitedText } from './release-text.js';
import { sendEfspReleaseMutation } from './release-send.js';

// One release request card and its answer (crc-sync docs/adr/0174, DES-RELEASE-2 §3.4, mockup scenes 2 and 4). The card
// shows what departure decides on (who asks, the flight, its runway, way out and cruise) and the restrictions the release
// may carry: HDG, ALT (from the stereo route's initial altitude) and VOID IF NOT OFF BY. RELEASED is one tap; REL AT…
// and HOLD… open one more field. A waiting card has the amber edge (something waits for an answer); a HOLD is grey.
//
// What is typed is kept per flight (`drafts`) so a redraw, which rebuilds the card, never loses it; the section does
// not redraw while the controller is in one of its fields.

const drafts = new Map(); // flightDataId -> { heading, altitude, voidTime, mode: null|'REL_AT'|'HOLD', relAt, delay }

function draftOf(request) {
  if (!drafts.has(request.flightDataId)) {
    const a = request.answer || {};
    drafts.set(request.flightDataId, {
      heading: a.heading || '', altitude: a.altitude || (request.flight && request.flight.initialAltitude) || '',
      voidTime: Number.isFinite(a.voidTimeUtc) ? formatZuluHhmm(a.voidTimeUtc) : '', mode: null,
      relAt: Number.isFinite(a.releaseTimeUtc) ? formatZuluHhmm(a.releaseTimeUtc) : '',
      delay: Number.isInteger(a.expectDelayMin) ? String(a.expectDelayMin) : '',
    });
  }
  return drafts.get(request.flightDataId);
}

/** Forget what was typed for a flight (after its answer was taken). */
export function clearReleaseDraft(flightDataId) { drafts.delete(flightDataId); }

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function field(label, value, cls = '') {
  const f = el('div', `efsp-release-f ${cls}`.trim());
  f.appendChild(el('span', '', label));
  f.appendChild(el('span', 'efsp-release-v', value || '—'));
  return f;
}

function input(label, draft, key, { placeholder = '', name }) {
  const f = el('div', 'efsp-release-f');
  f.appendChild(el('span', '', label));
  const i = document.createElement('input');
  i.type = 'text';
  i.value = draft[key];
  i.placeholder = placeholder;
  i.dataset.releaseInput = name;
  forceCaps(i);
  i.addEventListener('input', () => { draft[key] = i.value; });
  i.addEventListener('pointerdown', (e) => e.stopPropagation());
  f.appendChild(i);
  return f;
}

/**
 * @param {object} request the wire's request record
 * @param {{positionId:string, live:boolean, now:number, reopened:boolean, onDone:(id:string)=>void, onRedraw:()=>void}} ctx
 */
export function buildReleaseCard(request, { positionId, live, now, reopened, onDone, onRedraw }) {
  const d = draftOf(request);
  const flight = request.flight || {};
  const waiting = request.state === 'OPEN';
  const card = el('div', `efsp-release-card${waiting ? ' efsp-release-waiting' : ''}`);
  card.dataset.releaseCard = request.flightDataId;
  card.dataset.releaseState = request.state;

  const side = el('div', 'efsp-release-card-side');
  side.appendChild(el('div', '', 'REQ REL'));
  side.appendChild(el('div', 'efsp-release-card-from', `from ${(request.requestedBy && request.requestedBy.positionId) || '?'}`));
  side.appendChild(el('div', 'efsp-release-card-age', waitedText(request.requestedAt, now)));
  card.appendChild(side);

  const fields = el('div', 'efsp-release-card-fields');
  const acid = field('ACID', flight.acid);
  acid.lastChild.classList.add('efsp-release-acid');
  fields.append(acid, field('TYPE', cardTypeText(flight)), field('RWY', request.runwayEnd), field('STEREO', flight.stereoRouteName),
    field('CRUS ALT', flight.requestedAltitude));
  if (request.state === 'HOLD' && !reopened) {
    const a = request.answer || {};
    fields.appendChild(el('div', 'efsp-release-hold-text', Number.isInteger(a.expectDelayMin) ? `HOLD · EXPECT DELAY ${a.expectDelayMin} MIN` : 'HOLD'));
  } else {
    if (d.mode === 'REL_AT') fields.appendChild(input('REL AT', d, 'relAt', { placeholder: 'HHMM', name: 'rel-at' }));
    if (d.mode === 'HOLD') fields.appendChild(input('EXPECT DELAY MIN', d, 'delay', { placeholder: 'MIN', name: 'delay' }));
    if (d.mode !== 'HOLD') {
      fields.appendChild(input('HDG', d, 'heading', { name: 'heading' }));
      fields.appendChild(input('ALT', d, 'altitude', { name: 'altitude' }));
      fields.appendChild(input('VOID IF NOT OFF BY', d, 'voidTime', { placeholder: 'HHMM', name: 'void' }));
    }
  }
  card.appendChild(fields);

  const acts = el('div', 'efsp-release-acts');
  const buttons = [];
  const button = (text, cls, onClick) => {
    const b = el('button', `efsp-sbtn ${cls}`.trim(), text);
    b.disabled = !live;
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    if (live) b.addEventListener('click', (e) => { e.stopPropagation(); onClick(b); });
    buttons.push(b);
    return b;
  };
  const send = (answer, extra) => {
    for (const b of buttons) b.disabled = true;
    const restrictions = answer === 'HOLD' ? {} : { heading: d.heading.trim() || undefined, altitude: d.altitude.trim() || undefined, voidTimeUtc: d.voidTime.trim() || undefined };
    sendEfspReleaseMutation(positionId, { kind: 'AnswerRelease', flightDataId: request.flightDataId, answer, ...restrictions, ...extra }, {
      baseRev: request.rev,
      onAck: (ack) => {
        if (ack.ok) { clearReleaseDraft(request.flightDataId); onDone(request.flightDataId); } else for (const b of buttons) b.disabled = false;
        return false; // a refusal shows the panel's banner
      },
    });
  };
  const mode = (m) => { d.mode = d.mode === m ? null : m; onRedraw(); };

  if (d.mode === 'REL_AT') acts.appendChild(button('SEND REL AT', 'efsp-sbtn-go', () => send('RELEASE_TIME', { releaseTimeUtc: d.relAt.trim() })));
  else if (d.mode === 'HOLD') acts.appendChild(button('SEND HOLD', 'efsp-sbtn-go', () => send('HOLD', d.delay.trim() === '' ? {} : { expectDelayMin: Number(d.delay.trim()) })));
  else acts.appendChild(button('RELEASED', 'efsp-sbtn-go efsp-release-released', () => send('RELEASED', {})));
  const two = el('div', 'efsp-release-two');
  if (d.mode) two.appendChild(button('RELEASED', 'efsp-release-released', () => { d.mode = null; send('RELEASED', {}); }));
  if (d.mode !== 'REL_AT') two.appendChild(button('REL AT…', 'efsp-release-rel-at', () => mode('REL_AT')));
  if (d.mode !== 'HOLD') two.appendChild(button(request.state === 'HOLD' && !reopened ? 'HOLDING' : 'HOLD…', 'efsp-release-hold', () => mode('HOLD')));
  acts.appendChild(two);
  if (reopened) acts.appendChild(button('CLOSE', 'efsp-release-close', () => { clearReleaseDraft(request.flightDataId); onDone(request.flightDataId); }));
  card.appendChild(acts);
  return card;
}
