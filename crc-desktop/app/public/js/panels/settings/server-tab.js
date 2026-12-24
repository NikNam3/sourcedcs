'use strict';

// SERVER: where the client connects (sync-connection.js), and the radars' beams for whoever looks into what a radar sees.

import { effectiveConnection, resetConnection, saveConnection } from '../../sync-connection.js';
import { saveSettings, settings } from '../../settings.js';
import { onOffButton } from '../../value-button.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { hideLosProfile } from '../los-panel.js';
import { element } from '../flight/element.js';
import { settingButton, settingHeading, settingRow, textField } from './parts.js';

function setBeams(on) {
  settings.radarDebug = on;
  saveSettings();
  if (!on) hideLosProfile();
  markEfspChanged('map');
}

export function buildServerTab() {
  const now = effectiveConnection();
  const url = textField('CRC server', now.crcSyncUrl), login = textField('Login', now.casdoorEndpoint), client = textField('Client ID', now.casdoorClientId);
  const wrong = element('div', 'set-wrong');
  const connect = () => { wrong.textContent = saveConnection({ crcSyncUrl: url.value, casdoorEndpoint: login.value, casdoorClientId: client.value }) ?? ''; };
  const beams = onOffButton({ read: () => settings.radarDebug === true, set: setBeams, label: 'Radar beams' });
  return { elements: [
    settingHeading('CONNECTION'), settingRow('CRC server', [url]), settingRow('Login', [login]), settingRow('Client ID', [client]),
    settingRow('', [settingButton('RESET', resetConnection, 'The addresses it was delivered with'), settingButton('CONNECT', connect, 'Saves and loads the client again')]), wrong,
    settingHeading('DIAGNOSTICS'), settingRow('Radar beams', [beams.element], 'Draws each radar\'s beam, and the terrain under it for the radar pointed at in PANELS'),
  ] };
}
