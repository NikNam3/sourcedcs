'use strict';
// CRC's one popup (crc-desktop panels/flight/popup.js): under what was clicked, above it without room; Esc or a press outside closes it.
const Popup = (() => {
  let open = null;
  const close = () => { open?.forEach(e => e.remove()); open = null; };
  /** `choices` [text, value, off]; `input` adds a field, `ok` allows what was typed in it, `read` turns it into the value. */
  function show(anchor, { choices, on, ok, pick, label, input: typed, read = Number }) {
    close(); const back = document.createElement('div'), box = document.createElement('div'); back.className = 'pop-back'; box.className = 'pop';
    box.innerHTML = (typed ? `<input aria-label="${label}">` : '') + choices.map(([t, v, off]) => `<button data-v="${v}" ${off ? 'disabled' : ''} class="${v === on ? 'on' : ''}">${t}</button>`).join('');
    const input = box.querySelector('input'), take = (v) => { close(); pick(v); };
    back.onmousedown = (e) => { e.preventDefault(); close(); }; box.onclick = (e) => { const v = e.target.dataset.v; if (v) take(v); };
    if (input) input.onkeydown = (e) => { if (e.key === 'Enter') { if (ok(input.value)) take(read(input.value)); else input.classList.add('bad'); } };
    document.body.append(back, box); open = [back, box]; const a = anchor.getBoundingClientRect(), b = box.getBoundingClientRect();
    box.style.left = `${Math.max(6, Math.min(a.left, innerWidth - b.width - 6))}px`; box.style.top = `${Math.max(6, a.bottom + b.height + 6 <= innerHeight ? a.bottom + 2 : a.top - b.height - 2)}px`; (input ?? box.querySelector('.on') ?? box.querySelector('button')).focus();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(); } }, true);
  return { show };
})();
