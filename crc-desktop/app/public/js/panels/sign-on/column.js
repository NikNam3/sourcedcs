'use strict';

// The column beside the sign-on map: FIND, a request to this controller, the Positions of the place clicked (or found) with
// their frequencies and who has them, what is picked, and SIGN ON.

import { element } from '../flight/element.js';
import { formatFrequencies } from '../efsp/combination-rules.js';
import { getEfspPosition } from '../efsp/efsp-state.js';
import { combinesNeighbours } from '../efsp/facility-topology.js';
import { find, offMap } from './model.js';
import { groupedByPlace, isStuck, positionState } from './view.js';

/** The words of the one button: what it would do. */
export function goText({ signedOn, picks, pending }) {
  if (!pending.positions.length && pending.asks.length) return 'ASK';
  if (!signedOn) return 'SIGN ON';
  return picks ? 'CHANGE' : 'SIGN OFF';
}

/**
 * @param {HTMLElement} root
 * @param {{ pick, watch, pickOnly, clear, submit, close, gave }} on what a click does
 * @returns {{ draw(view), clearFind() }} view: { places, focus, picked, signedOn, pending, line }
 */
export function createColumn(root, on) {
  const search = element('input', 'sign-on-find');
  search.placeholder = 'FIND';
  search.spellcheck = false;
  const ask = element('div', 'sign-on-asks');
  const list = element('div', 'sign-on-list');
  const yours = element('div', 'sign-on-yours');
  const line = element('div', 'sign-on-line');
  line.setAttribute('role', 'status');
  const [close, clear, go] = ['CLOSE', 'CLEAR', ''].map(text => element('button', '', text));
  go.className = 'sign-on-go';
  const buttons = element('div', 'sign-on-buttons');
  buttons.append(close, clear, go);
  root.replaceChildren(search, ask, list, yours, line, buttons);
  let last = null;

  function head(text, detail = '') {
    const node = element('div', 'sign-on-head', text);
    node.append(element('span', '', detail));
    return node;
  }

  function row(place, positionId, name, detail) {
    const { picked } = last;
    const state = positionState(place.facilityId, positionId, picked);
    const holder = picked.holderOf(positionId);
    const stuck = state === 'no' || isStuck(place.facilityId, positionId, picked);
    const node = element('div', `sign-on-row ${state}${stuck ? ' stuck' : ''}`);
    node.dataset.position = positionId;
    const text = element('span', 'sign-on-name', name);
    text.append(element('small', '', formatFrequencies(getEfspPosition(positionId)?.frequencies)));
    node.append(element('span', 'sign-on-box'), text, element('span', 'sign-on-detail', holder || detail));
    if (holder) {
      const observe = element('button', 'sign-on-observe', 'OBS', 'Sign on as Observer');
      observe.addEventListener('click', (e) => { e.stopPropagation(); on.watch(place.facilityId, positionId); });
      node.append(observe);
    }
    if (!stuck) node.addEventListener('click', () => on.pick(place.facilityId, [positionId]));
    return node;
  }

  function drawList() {
    const { places, focus } = last;
    if (search.value.trim()) {
      const hits = find(places, search.value);
      list.replaceChildren(head('FIND', String(hits.length)), ...hits.map(h => row(h.place, h.positionId, h.positionId, h.place.kind === 'LIST' ? '' : h.place.id === h.positionId ? h.facilityId : h.place.name)));
      return;
    }
    const place = places.find(p => p.facilityId === focus?.facilityId && p.id === focus.id);
    if (!place) { list.replaceChildren(...offMap(places).flatMap(p => [head(p.name, p.id === p.name ? '' : p.id), ...p.positions.map(id => row(p, id, id, ''))])); return; }
    const isAirspace = place.kind === 'AIRSPACE';
    const rows = isAirspace ? [...place.layers].reverse().map(l => row(place, l.positionId, place.layers.length > 1 ? `${place.id}${l.letter}` : l.positionId, l.limits)) : place.positions.map(p => row(place, p, p, ''));
    list.replaceChildren(head(place.name, place.id), ...rows);
    if (isAirspace && combinesNeighbours(place.facilityId)) {
      const sectors = places.filter(p => p.facilityId === place.facilityId && p.kind === 'AIRSPACE');
      const quick = element('div', 'sign-on-quick');
      for (const [text, of] of [['ALL SECTORS', p => p.positions], ['LOWER', p => p.positions.slice(0, 1)], ['UPPER', p => p.positions.slice(-1)]]) {
        const button = element('button', '', text);
        button.addEventListener('click', () => on.pickOnly(place.facilityId, sectors.flatMap(of)));
        quick.append(button);
      }
      list.append(quick);
    }
  }

  function drawYours() {
    const { places, picked } = last;
    const all = Object.values(picked.draft).flat();
    const line_ = (group, className, detail) => {
      const node = element('div', `sign-on-row ${className}`);
      node.append(element('span', 'sign-on-name', group.text), element('span', 'sign-on-detail', `${detail}  ×`.trim()));
      node.addEventListener('click', () => on.pick(group.facilityId, group.positions));
      return node;
    };
    yours.replaceChildren(head('YOURS'), ...groupedByPlace(places, all).map(g => line_(g, 'mine', g.positions.every(p => picked.holderOf(p)) ? `OBS ${g.detail}` : g.detail)),
      ...groupedByPlace(places, [...picked.asked]).map(g => line_(g, 'asked', `ASK ${picked.holderOf(g.positions[0])}`)));
  }

  search.addEventListener('input', () => { if (last) drawList(); });
  close.addEventListener('click', () => on.close());
  clear.addEventListener('click', () => on.clear());
  go.addEventListener('click', () => on.submit());

  return {
    askRoot: ask,
    clearFind() { search.value = ''; },
    draw(view) {
      last = view;
      drawList();
      drawYours();
      const picks = Object.values(view.picked.draft).some(ids => ids.length);
      line.textContent = view.line;
      close.hidden = !view.signedOn;
      clear.disabled = !picks && view.picked.asked.size === 0;
      go.textContent = goText({ signedOn: view.signedOn, picks, pending: view.pending });
      go.disabled = !view.pending.positions.length && !view.pending.asks.length;
    },
  };
}
