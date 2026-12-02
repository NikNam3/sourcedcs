'use strict';

// Renders target-picker.js's model: the Facility select, the Position select, or the one receiver as text. It decides
// nothing: what shows and what is chosen is the model's. A leaf module: it imports nothing.

function _option(value, text, { disabled = false } = {}) {
  const opt = document.createElement('option');
  opt.value = value;
  opt.textContent = text;
  opt.disabled = disabled;
  return opt;
}

function _fill(select, placeholder, items, value) {
  select.replaceChildren(_option('', placeholder, { disabled: true }), ...items.map(([v, text]) => _option(v, text)));
  select.value = value || '';
  if (!value) select.children[0].selected = true;
}

/**
 * The picker's elements, appended to `parent`. `onFacility(id)` / `onPosition(id)` are called when the controller picks
 * one; `showModel(model)` shows the model. `positionLabel(target)` words a Position option, `positionTestId` marks its select.
 */
export function buildTargetPicker(parent, { onFacility, onPosition, positionLabel = (t) => t.positionId, positionTestId = null } = {}) {
  const facilitySelect = document.createElement('select');
  facilitySelect.className = 'efsp-coordinate-facility-select';
  facilitySelect.setAttribute('aria-label', 'Facility');
  const positionSelect = document.createElement('select');
  positionSelect.className = 'efsp-coordinate-target-select';
  positionSelect.setAttribute('aria-label', 'receiver');
  if (positionTestId) positionSelect.dataset.testid = positionTestId;
  const receiver = document.createElement('span');
  receiver.className = 'efsp-coordinate-receiver';
  facilitySelect.addEventListener('change', () => onFacility && onFacility(facilitySelect.value || null));
  positionSelect.addEventListener('change', () => onPosition && onPosition(positionSelect.value || null));
  parent.append(facilitySelect, positionSelect, receiver);

  return {
    showModel(model) {
      facilitySelect.hidden = !model.showPicker || !model.showFacility;
      _fill(facilitySelect, 'Choose a Facility…', model.facilities.map(f => [f, f]), model.showFacility ? model.facilityId : null);
      positionSelect.hidden = !model.showPicker || !model.showPosition;
      _fill(positionSelect, 'Choose a receiver…', model.positions.map(t => [t.positionId, positionLabel(t)]),
        model.showPosition && model.selected ? model.selected.positionId : null);
      receiver.hidden = !model.receiverText;
      receiver.textContent = model.receiverText ? positionLabel(model.selected) : '';
    },
  };
}
