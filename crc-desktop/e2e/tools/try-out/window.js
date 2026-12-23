'use strict';

/* A controller's window for the try-out: the page the Electron app shows, already logged in as `name`. An app window, as Electron's is: one
   with tabs keeps Ctrl+Tab and the like for itself. */

const { chromium } = require('@playwright/test');
const { fakeToken } = require('../../helpers/app');

const A_DAY_S = 86400;

async function openWindow(url, name) {
  const context = await chromium.launchPersistentContext('', { headless: false, viewport: null, args: ['--start-maximized', '--app=data:text/html,'] });
  const page = context.pages()[0] ?? await context.waitForEvent('page');
  await page.addInitScript((token) => localStorage.setItem('crc-desktop-sync-token', token), fakeToken(name, A_DAY_S));
  await page.goto(url);
  return page;
}

module.exports = { openWindow };
