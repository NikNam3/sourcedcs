/* The STRIPS panel of one session over crc-sync's own flight wire (STATE-MODEL-PLAN-S3 Tasks 8 to 10): the panel is
   mounted in the DOM stub, `act` plays any session's message and shows this one its frames. With `answering: true` what
   the panel sends is answered by the server at once; without, a test answers with `answer(message)` or `dispatch`. */
import { createRequire } from 'node:module';
import { freshGraph } from './fresh-graph.mjs';
import { wireKit } from '../../../crc-sync/tests/helpers/flight-wire-kit.mjs';
import { shippedTopology } from './topology-fixture.mjs';

const { makeElement, descendants } = createRequire(import.meta.url)('./dom-stub.js');
export { descendants };
const wire = (f) => JSON.parse(JSON.stringify(f));

export async function stripsPanel(hats, { answering = false, topology = shippedTopology(), ...opts } = {}) {
  const g = freshGraph();
  const root = makeElement('div');
  document.getElementById = (id) => (id === 'strips-panel' ? root : null);
  document.createElement = makeElement;
  const body = document.body = makeElement('body');
  const keyListeners = [];
  document.addEventListener = (type, fn) => { if (type === 'keydown') keyListeners.push(fn); };
  const efsp = await g.import('panels/efsp/efsp-ws.js');
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(topology);
  const { dispatchEfspMessage } = await g.import('panels/efsp/efsp-message-registry.js');
  await g.import('panels/flight/flight-messages.js');
  await g.import('panels/airspace/airspace-messages.js');
  const selection = await g.import('panels/flight/selection.js');
  const suggestions = await g.import('panels/flight/suggestions.js');
  const { initStripsPanel } = await g.import('panels/flight/strips-panel.js');
  const w = wireKit(opts);
  const me = w.session('alice', hats);
  const sent = [];
  const dispatch = (f) => dispatchEfspMessage(wire(f));
  const answer = (m) => { const r = w.wire.handle(me, m); dispatch(r.ack); for (const f of w.deliver(r.frames).get(me)) dispatch(f); };
  efsp.setEfspSender('_sendEfsp', (m) => { const msg = wire(m); sent.push(msg); if (answering && msg.clientMutationId) queueMicrotask(() => answer(msg)); return true; });
  initStripsPanel();
  dispatch(me.snapshot);
  const act = (session, type, body) => { const r = w.ok(session, type, body); for (const f of r.out.get(me)) dispatch(f); return r; };
  const all = () => descendants(root);
  const find = (name) => all().find(e => e.className === name);
  const strip = (id, hat) => all().find(e => e.dataset.strip === `${id}@${hat}`);
  const text = (el) => [el.textContent, ...el.children.map(text)].filter(Boolean).join(' ');
  const input = all().find(e => e.tagName === 'input');
  const chipEls = () => all().filter(e => e.className.split(' ').includes('strips-chip'));
  const popup = () => descendants(body).find(e => e.className === 'strips-popup') ?? null;
  const inPopup = () => (popup() ? descendants(popup()) : []);
  return { g, w, body, popup,
    popupField: () => inPopup().find(e => ['input', 'textarea'].includes(e.tagName)),
    popupButtons: () => inPopup().filter(e => e.tagName === 'button').map(e => text(e)),
    press(label) { const b = inPopup().find(e => e.tagName === 'button' && text(e).startsWith(label)); if (!b) throw new Error(`no ${label}: ${inPopup().filter(e => e.tagName === 'button').map(e => text(e))}`); b.fire('click'); },
    docKey(key) { const e = { key, preventDefault() {}, stopImmediatePropagation() {}, stopPropagation() {} }; for (const fn of keyListeners) fn(e); },
    backdrop: () => descendants(body).find(e => e.className === 'strips-backdrop') ?? null, me, act, sent, all, strip, text, selection, suggestions, efsp, root, dispatch, answer, input, line: find('strips-line'),
    type(value) { input.value = value; input.fire('input'); },
    key(key, over = {}) { return input.fire('keydown', { key, ...over }); },
    chips: () => chipEls().map(e => text(e)),
    chipOn: () => chipEls().filter(e => e.className.includes('is-on')).map(e => text(e))[0],
    field: (id, hat, fact) => descendants(strip(id, hat)).find(e => e.dataset.fact === fact),
    buttons: (id, hat) => descendants(strip(id, hat)).filter(e => e.tagName === 'button'),
    create: (s, hat, callsign, over = {}) => { act(s, 'flight-create', { hat, callsign, rules: 'IFR', airborne: false, ...over }); return w.flightNamed(callsign).id; } };
}
