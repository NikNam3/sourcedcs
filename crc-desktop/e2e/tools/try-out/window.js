'use strict';

/* A controller's window for the try-out: the page the Electron app shows, already logged in as `name`. */

const { chromium } = require('@playwright/test');
const { fakeToken } = require('../../helpers/app');

const A_DAY_S = 86400;

async function openWindow(url, name) {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();
  await page.addInitScript((token) => localStorage.setItem('crc-desktop-sync-token', token), fakeToken(name, A_DAY_S));
  await page.goto(url);
  return page;
}

module.exports = { openWindow };
