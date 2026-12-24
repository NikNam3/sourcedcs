'use strict';

// The dropdown a panel that may be open several times picks its station with: an airfield (airport/), an approach (par/). One select for as
// long as the panel is open, touched only when it says something new: one made anew under the pointer would close. A leaf.

/** @param {{ label: string, onPick: (id: string) => void }} o @returns {{ element: HTMLElement, update: (options: { id: string, text: string }[], shown: string|null) => void }} with one station there is nothing to pick: hidden */
export function createStationSelect({ label, onPick }) {
  const element = document.createElement('select');
  element.className = 'radio-select station-select';
  element.setAttribute('aria-label', label);
  element.addEventListener('change', () => onPick(element.value));
  let said = '';
  return {
    element,
    update(options, shown) {
      const says = JSON.stringify(options);
      if (says !== said) {
        said = says;
        element.replaceChildren(...options.map(({ id, text }) => Object.assign(document.createElement('option'), { value: id, textContent: text })));
      }
      if (shown !== null && element.value !== shown) element.value = shown;
      element.hidden = options.length < 2;
    },
  };
}
