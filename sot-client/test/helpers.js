'use strict';
// The client tests' fake SOT: a node:http server whose answers each test sets.

const http = require('node:http');

// A fake SOT on a free port. `handle(req, res, body)` answers each request; `requests` records them.
async function fakeSot(handle) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      handle(req, res, body);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const stop = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return { baseUrl, requests, stop };
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

// A base URL nothing listens on: a fake started and stopped.
async function deadUrl() {
  const sot = await fakeSot(() => undefined);
  await sot.stop();
  return sot.baseUrl;
}

async function waitFor(condition) {
  const deadline = Date.now() + 5000;
  while (!condition() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  return condition();
}

const OK = { state: 'OK', value: { text: 'hi' }, asOf: '2026-11-29T10:00:00.000Z' };

module.exports = { fakeSot, json, deadUrl, waitFor, OK };
