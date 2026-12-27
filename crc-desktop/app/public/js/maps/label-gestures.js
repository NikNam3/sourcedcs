'use strict';

// The pointer on a contact of one map: its label opened, dragged and clicked, a heading drawn from it, its popups. What the pointer is
// doing is label-machine.js's; this file feeds it the events and does what follows. Wired once per map, from its 'load'.

import { atcTargetClick } from '../atc-scope.js';
import { updateMap } from '../geojson.js';
import { setGestureDrawing } from '../map-layers-gestures.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { bindingStrip } from '../panels/flight/bind-pick.js';
import { bindContact, selectContact } from '../panels/flight/contact-click.js';
import { editContactValue, mayEditContact, turnContact } from '../panels/flight/contact-values.js';
import { showTrackPanel } from '../panels/track-panel.js';
import { coverageAtc, tracks } from '../picture.js';
import { getTextSizePx, TEXT_OFFSET_EM } from '../scope-constants.js';
import { bullseyePickTarget } from '../view-state.js';
import { rectIn, windowOf } from '../windows.js';
import { turnToward } from './heading-turn.js';
import { fieldAt, glyphWidths } from './label-fields.js';
import { DRAG_PX, litField, step } from './label-machine.js';
import { isAtcOn, opensLabels } from './map-types.js';
import { standpointOf } from './top-down.js';
import { lookOf, readyViews, visibleViews } from './views.js';

const HOVER_PX = 3;
const LABEL_FONT = 'Roboto Mono Regular,Noto Sans Regular'; // map-layers-tracks.js atc-labels
const LABELS = ['unit-labels', 'atc-labels'];
const TARGETS = ['atc-targets', 'atc-symbols', 'center-targets', 'unit-squares'];

const setCursor = ({ map, label }) => { map.getCanvas().style.cursor = bindingStrip() ? 'cell' : litField(label) ? 'pointer' : 'crosshair'; };
onEfspChanged('map', () => readyViews().forEach(setCursor));

/** The value of the opened label under the pointer that a click would do something with, with its box in the map's pixels, or null. */
function valueUnder({ map, openLabel }, id, point) {
  if (openLabel?.id !== id || bindingStrip()) return null;
  const hit = fieldAt(openLabel, point, glyphWidths(map, LABEL_FONT));
  return hit && mayEditContact(id, hit.field) ? hit : null;
}

/** From the contact to its label, in degrees. */
function labelOffset(view, id, track) {
  const { map, labelOffsets } = view;
  const kept = labelOffsets.get(id);
  if (kept) return kept;
  const { x, y } = map.project([track.lon, track.lat]);
  const at = map.unproject([x + TEXT_OFFSET_EM[0] * getTextSizePx(view), y + TEXT_OFFSET_EM[1] * getTextSizePx(view)]);
  return [at.lat - track.lat, at.lng - track.lon];
}

export function wireLabelGestures(view) {
  const { map } = view;
  const canvas = map.getCanvas();
  let grabbed = null;  // { x, y, mouse, offset }: where the press began, and where the label was
  let lastClick = null;

  const go = (type, detail) => {
    const next = step(view.label, type, detail);
    if (next === view.label) return;
    view.label = next;
    setCursor(view);
    updateMap();
  };
  const onPage = (box) => { const { left, top } = canvas.getBoundingClientRect(); return rectIn(canvas, new DOMRect(left + box.left, top + box.top, box.right - box.left, box.bottom - box.top)); };
  const pointOf = (e) => { const { left, top } = canvas.getBoundingClientRect(); return { x: e.clientX - left, y: e.clientY - top }; };
  const near = ({ x, y }, layers) => map.queryRenderedFeatures([[x - HOVER_PX, y - HOVER_PX], [x + HOVER_PX, y + HOVER_PX]], { layers });
  const clearTurn = () => { view.turn = null; setGestureDrawing(map, null); };

  // ── A press: a click, the label moved, or a heading drawn ──
  function moveLabel(mouse) {
    view.labelOffsets.set(view.label.id, [grabbed.offset[0] + mouse.lat - grabbed.mouse.lat, grabbed.offset[1] + mouse.lng - grabbed.mouse.lng]);
    updateMap();
  }

  function drawTurn(mouse) {
    const from = tracks.get(view.label.id);
    const to = { lat: mouse.lat, lon: mouse.lng };
    view.turn = turnToward(from, to);
    setGestureDrawing(map, from, view.turn?.to ?? to, view.turn ? `H${String(view.turn.heading).padStart(3, '0')}` : '---'); // no variation known: nothing to send
  }

  function onMove(e) {
    const { x, y } = pointOf(e);
    go('travel', { px: Math.hypot(x - grabbed.x, y - grabbed.y) });
    if (view.label.at === 'MOVING') moveLabel(map.unproject([x, y]));
    if (view.label.at === 'TURNING' && tracks.has(view.label.id)) drawTurn(map.unproject([x, y])); else if (view.turn) clearTurn();
  }

  function onUp(e) {
    if (e.button !== 0) return;
    const { x, y } = pointOf(e);
    const { label: { at, id }, turn } = view;
    const back = Math.hypot(x - grabbed.x, y - grabbed.y) < DRAG_PX; // brought back to where it began: given up
    listen(false);
    if (!view.ready) return; // the map was closed meanwhile
    map.dragPan.enable();
    clearTurn();
    go('release');
    if (at === 'TURNING' && turn && !back) turnContact(id, turn.heading, rectIn(canvas, new DOMRect(e.clientX, e.clientY, 0, 0)));
  }

  function giveUp() { clearTurn(); go('cancel'); }

  function onKey(e) {
    if (e.key !== 'Escape' || view.label.at !== 'TURNING') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    giveUp();
  }

  let heardIn = window; // the window this map was in when the press began
  /** On the window, so a button let go beside the map ends it too. */
  function listen(on) {
    const how = on ? 'addEventListener' : 'removeEventListener';
    if (on) heardIn = windowOf(canvas);
    heardIn[how]('mousemove', onMove); heardIn[how]('mouseup', onUp); heardIn[how]('keydown', onKey, true); heardIn[how]('blur', giveUp);
  }

  function onDown(e) { // no preventDefault: the click event is still to come
    const id = String(e.features[0].properties.id), track = tracks.get(id);
    if (e.originalEvent.button !== 0 || !track || grabbed?.event === e.originalEvent) return;
    const { x, y } = e.point;
    grabbed = { event: e.originalEvent, x, y, mouse: map.unproject([x, y]), offset: labelOffset(view, id, track) };
    go('press', { id, field: valueUnder(view, id, e.point)?.field });
    map.dragPan.disable();
    listen(true);
  }

  // ── A click ──
  // One gesture, wherever it lands: on the contact's label, its target or its tactical square (human). A strip that waits for its target
  // gets it. On a value of an opened label it opens that value's popup. Else an ATC contact answers by the state it is in
  // (contact-state.js). Its strip is selected in every case, and the track info panel, the tactical controller's (H71 default 7), opens:
  // a controller signed on to an ATC Position never gets it.
  function clickContact(e) {
    if (bullseyePickTarget) return;
    e.preventDefault(); // the map's own click would close the panel
    if (lastClick === e.originalEvent) return; // several layers under one click
    lastClick = e.originalEvent;
    const id = String(e.features[0].properties.id);
    if (bindContact(id)) return;
    const value = valueUnder(view, id, e.point); // before the click changes what I may write
    if (!value && isAtcOn(view.type, tracks.get(id))) atcTargetClick(id, Date.now(), standpointOf(lookOf(view), visibleViews()));
    selectContact(id);
    if (!coverageAtc) showTrackPanel(id);
    if (value) {
      go('open', { field: value.field });
      if (!editContactValue(id, value.field, onPage(value), () => go('close'))) go('close');
    }
    updateMap();
  }

  // ── The right button: a contact's route on this map, shown or not; beside every contact, none any more. Dragged, it measures ──
  let pressedAt = null;
  map.on('mousedown', (e) => { if (e.originalEvent.button === 2) pressedAt = e.point; });
  map.on('contextmenu', (e) => {
    if (pressedAt && pressedAt.dist(e.point) >= DRAG_PX) return;
    const id = near(e.point, [...LABELS, ...TARGETS])[0]?.properties.id;
    if (id === undefined) view.routes.clear(); else if (!view.routes.delete(String(id))) view.routes.add(String(id));
    updateMap();
  });

  setCursor(view);
  for (const layer of LABELS) {
    map.on('mousedown', layer, onDown);
    map.on('click', layer, (e) => { if (view.label.dragged && !bullseyePickTarget) { e.preventDefault(); lastClick = e.originalEvent; } else clickContact(e); });
  }
  for (const layer of TARGETS) map.on('click', layer, clickContact);

  // ── The pointer on a contact, its label or its target, opens the label ──
  if (!opensLabels(view.type)) return;
  map.on('mousemove', ({ point: { x, y }, originalEvent }) => {
    if (originalEvent.buttons) return;
    const under = near({ x, y }, ['atc-labels', ...TARGETS]);
    const id = under.length ? String((under.find(f => f.properties.id === view.label.id) ?? under[0]).properties.id) : null;
    go('point', { id, field: id === null ? null : valueUnder(view, id, { x, y })?.field });
  });
  map.on('mouseout', () => go('point', {}));
}
