// ═══════════════════════════════════════════════════════════
// loadout.js — Loadout code parser and visual renderer
//
// FORMAT:  AAA+NXccc[L] NXccc[L] ...   (weapon groups separated by NX)
//
//   AAA  = 3-digit air-to-air code (each digit = count)
//          digit 1 → Fox 3 (active radar, e.g. AIM-120)
//          digit 2 → Fox 1 (semi-active radar, e.g. AIM-7)
//          digit 3 → Fox 2 (IR, e.g. AIM-9)
//
//   +    = gun ammo present (omitted if no gun)
//
//   NXccc[L] = one weapon group:
//              N   = quantity (single digit)
//              X   = literal separator
//              ccc = base weapon code (1–3 digits)
//              L   = variant letter, present only for weapon families that
//                    share a base number (AGM-65/88/154).  Absent for
//                    single-variant families (GBU-38 → '38', AGM-158 → '158').
//
// EXAMPLES:
//   301            → 3×Fox3, 0×Fox1, 1×Fox2, no gun
//   501+           → 5×Fox3, 0×Fox1, 1×Fox2, gun
//   301+3X381X114  → 3×Fox3, 0×Fox1, 1×Fox2, gun, 3×GBU-38, 1×AGM-114
//   002+2X88C      → 0×Fox3, 0×Fox1, 2×Fox2, gun, 2×AGM-88C HARM
//   301+3X65D2X65K → 3×Fox3, 0×Fox1, 1×Fox2, gun, 3×AGM-65D, 2×AGM-65K
//
// PARSING RULE for weapon groups (post-+ section):
//   Split on boundaries where a digit is followed by 'X'.
//   "3X65D2X65K" → ["3X65D", "2X65K"]
//   The digit before X is always quantity; remainder is the code (numeric,
//   or numeric + variant letter for multi-variant families).
// ═══════════════════════════════════════════════════════════

'use strict';

// ── Weapon database ──────────────────────────────────────────
// Codes match the numeric portion of designations:
//   missiles: last 2-3 digits of the designation number
//   bombs:    2-3 digit number from GBU/Mk/CBU designation
//
// This is the decoder half of the short-code format; the encoder half is
// tools/miztoyaml (it produces the codes this table looks up). Both halves
// read the same table (byDcsName encodes, codes decodes): the encoder from
// refdata/weapons/short-codes.json, this decoder from the SOT's weapon codes,
// which the server serves at /refdata/v1. The table is filled by loadWeaponTable()
// before app.js decodes the first package; a code it lacks renders as
// "Unknown (code X)".
let WEAPON_DB = null;

// One colour per weapon category (the MFD theme uses these as badge colours).
const CAT_COLOR = {
  'agm': '#c084fc',
  'gbu': '#4fc3f7',
  'cbu': '#ff4444',
  'mk':  '#7a7875',
  'rkt': '#ffb020',
};
const UNKNOWN_COLOR = '#7a7875';

// Professional theme badge colours.
const WEAPON_COLORS_PRO = {
  'agm': '#4a1a6b',  // purple
  'gbu': '#1a3a6b',  // navy
  'cbu': '#9b1c1c',  // dark red
  'mk':  '#4a4845',  // gray
  'rkt': '#7c5000',  // amber
};

/** Fills WEAPON_DB from /refdata/v1/weapons/short-codes.json `codes` (the SOT's weapon codes); on failure leaves it empty and toasts once. */
function loadWeaponTable() {
  return fetch('refdata/v1/weapons/short-codes.json')
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      const db = {};
      Object.entries(data.codes).forEach(function ([code, w]) {
        db[code] = { name: w.name, full: w.full, cat: w.cat, color: CAT_COLOR[w.cat] || UNKNOWN_COLOR };
      });
      WEAPON_DB = db;
    })
    .catch(function (err) {
      console.error('Failed to load refdata/v1/weapons/short-codes.json:', err);
      WEAPON_DB = Object.create(null);  // every code decodes as "Unknown (code X)"
      showToast('weapon table unavailable', 'error');
    });
}

function weaponColor(cat) {
  return (STATE.theme === 'movie' ? CAT_COLOR : WEAPON_COLORS_PRO)[cat] || UNKNOWN_COLOR;
}

// ── Air-to-air reference ─────────────────────────────────────
const AA_SLOTS = [
  { fox: 3, name: 'Fox 3', full: 'AIM-120 AMRAAM (Active Radar)',    cat: 'fox3' },
  { fox: 1, name: 'Fox 1', full: 'AIM-7 Sparrow (Semi-Active Radar)', cat: 'fox1' },
  { fox: 2, name: 'Fox 2', full: 'AIM-9 Sidewinder (IR)',            cat: 'fox2' },
];
const FOX_COLORS_PRO = { fox3: '#003d6b', fox1: '#4a1a6b', fox2: '#1a5c2e' };
const FOX_COLORS_MFD = { fox3: '#4fc3f7', fox1: '#c084fc', fox2: '#39ff7a' };
function foxColor(cat) {
  return (STATE.theme === 'movie' ? FOX_COLORS_MFD : FOX_COLORS_PRO)[cat];
}

// ── Parser ───────────────────────────────────────────────────
/**
 * parseLoadout('301+3X381X114') → {
 *   aa: [{fox:3, name:'Fox 3', count:3}, {fox:1, name:'Fox 1', count:0}, {fox:2, name:'Fox 2', count:1}],
 *   gun: true,
 *   weapons: [{qty:3, code:'38', info:{...}}, {qty:1, code:'114', info:{...}}],
 *   raw: '301+3X381X114'
 * }
 */
function parseLoadout(raw) {
  if (!raw) return null;
  const str = String(raw).trim();

  const plusIdx = str.indexOf('+');
  const hasGun  = plusIdx !== -1;

  // Air-to-air prefix: always 3 digits; AG part follows '+' or starts at position 3
  const aaStr = hasGun ? str.slice(0, plusIdx) : str.slice(0, 3);
  const agStr = hasGun ? str.slice(plusIdx + 1) : str.slice(3);

  // Parse AA: each character is a count
  const aa = AA_SLOTS.map((slot, i) => ({
    ...slot,
    count: parseInt(aaStr[i] || '0', 10) || 0,
  }));

  // Parse weapon groups from agStr
  if (!WEAPON_DB) throw new Error('loadout: weapon table not loaded yet (app.js loads it before the first package)');
  // Uses WEAPON_DB to resolve ambiguous code boundaries when multi-digit
  // quantities follow digit-only codes (e.g. "3X3812XB107" → 3×GBU-38 + 12×BLU-107).
  const weapons = [];
  if (agStr.length > 0) {
    const re = /(\d+)X/g;
    let m;
    while ((m = re.exec(agStr)) !== null) {
      const qty = parseInt(m[1], 10);
      let   pos = m.index + m[0].length; // position right after 'X'

      // Parse code: optional letter prefix + digits + optional letter suffix
      const codeStart = pos;
      if (pos < agStr.length && /[A-Z]/.test(agStr[pos])) pos++;
      while (pos < agStr.length && /\d/.test(agStr[pos])) pos++;
      if (pos < agStr.length && /[A-Z]/.test(agStr[pos])) pos++;

      // Prefer the longest code that exists in WEAPON_DB; if the full code
      // is unknown, try shorter prefixes so trailing digits can serve as the
      // quantity of the next group (e.g. "381" → "38" when "381" is unknown).
      let code = agStr.slice(codeStart, pos);
      if (!WEAPON_DB[code]) {
        for (let end = pos - 1; end > codeStart; end--) {
          const candidate = agStr.slice(codeStart, end);
          if (WEAPON_DB[candidate]) { code = candidate; pos = end; break; }
        }
      }

      re.lastIndex = pos; // advance past the code for next iteration

      weapons.push({
        qty,
        code,
        info: WEAPON_DB[code] || { name: code, full: `Unknown (code ${code})`, cat: 'unknown', color: UNKNOWN_COLOR },
      });
    }
  }

  return { aa, gun: hasGun, weapons, raw: str };
}

// ── Detail panel widget (expanded, with full names) ──────────
/**
 * Returns a DOM element showing the full loadout breakdown
 * for use in the mission detail panel.
 */
function loadoutWidget(raw) {
  const parsed = parseLoadout(raw);
  if (!parsed) {
      return el('div', 'dv sm', '—');
  }

  const wrap = el('div', 'lo-widget');

  // Raw code display
  const rawLine = el('div', 'lo-raw', parsed.raw);
  wrap.appendChild(rawLine);

  // Section: Air-to-Air
  const aaSection = el('div', 'lo-section');
  aaSection.appendChild(el('div', 'lo-section-lbl', 'AIR-TO-AIR'));
  const aaGrid = el('div', 'lo-aa-grid');
  parsed.aa.forEach(slot => {
    const cell = el('div', 'lo-aa-cell' + (slot.count === 0 ? ' lo-zero' : ''));
    const countEl = el('div', 'lo-aa-count', String(slot.count));
    countEl.style.color = slot.count > 0 ? foxColor(slot.cat) : 'var(--text-3)';
    cell.appendChild(countEl);
    cell.appendChild(el('div', 'lo-aa-name', slot.name));
    cell.appendChild(el('div', 'lo-aa-full', slot.full));
    cell.title = slot.full;
    aaGrid.appendChild(cell);
  });

  // Gun cell
  const gunCell = el('div', 'lo-aa-cell' + (parsed.gun ? '' : ' lo-zero'));
  const gunCount = el('div', 'lo-aa-count', parsed.gun ? '+' : '—');
  gunCount.style.color = parsed.gun ? 'var(--amber)' : 'var(--text-3)';
  gunCell.appendChild(gunCount);
  gunCell.appendChild(el('div', 'lo-aa-name', 'GUN'));
  gunCell.appendChild(el('div', 'lo-aa-full', parsed.gun ? 'Gun ammo loaded' : 'No gun ammo'));
  aaGrid.appendChild(gunCell);

  aaSection.appendChild(aaGrid);
  wrap.appendChild(aaSection);

  // Section: Weapons (if any)
  if (parsed.weapons.length > 0) {
    const wpnSection = el('div', 'lo-section');
    wpnSection.appendChild(el('div', 'lo-section-lbl', 'STORES'));
    parsed.weapons.forEach(w => {
      const row = el('div', 'lo-wpn-row');
      const badge = el('span', 'lo-wpn-badge', w.info.name);
      badge.style.background = weaponColor(w.info.cat);
      row.appendChild(badge);
      row.appendChild(el('span', 'lo-wpn-qty', `${w.qty}×`));
      row.appendChild(el('span', 'lo-wpn-full', w.info.full));
      wpnSection.appendChild(row);
    });
    wrap.appendChild(wpnSection);
  }

  return wrap;
}
