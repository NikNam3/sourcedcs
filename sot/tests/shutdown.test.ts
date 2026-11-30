import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mock, test } from 'node:test';

import { createShutdown, onShutdownSignals } from '../src/shutdown.ts';
import { waitFor, withStream } from './helpers/sse-harness.ts';

const HEARTBEAT_MS = 37; // distinct, so the spy can tell the stream's heartbeat from any other interval
const quiet = (): void => undefined;

test('shutdown ends an open stream, clears its heartbeat, closes the database and exits 0', () => {
  const setSpy = mock.method(globalThis, 'setInterval');
  const clearSpy = mock.method(globalThis, 'clearInterval');
  return withStream(
    async (h) => {
      const stream = await h.open('?topics=test.note');
      await stream.next();
      const heartbeat = setSpy.mock.calls.find((call) => call.arguments[1] === HEARTBEAT_MS)?.result;
      assert.ok(heartbeat !== undefined, 'the stream started a heartbeat');
      const exits: number[] = [];
      let dbClosed = false;
      const shutdown = createShutdown({
        server: h.server,
        db: {
          close: () => {
            dbClosed = true;
            return Promise.resolve();
          },
        },
        exit: (code) => exits.push(code),
        log: quiet,
      });
      shutdown('SIGTERM');
      const within = new Promise<false>((resolve) => {
        setTimeout(() => {
          resolve(false);
        }, 5000).unref();
      });
      assert.ok(await Promise.race([stream.ended.then(() => true), within]), 'the stream ended');
      assert.ok(await waitFor(() => exits.length > 0));
      assert.deepEqual(exits, [0]);
      assert.ok(dbClosed);
      assert.ok(clearSpy.mock.calls.some((call) => call.arguments[0] === heartbeat));
    },
    { heartbeatMs: HEARTBEAT_MS },
  ).finally(() => {
    setSpy.mock.restore();
    clearSpy.mock.restore();
  });
});

const idleServer = (onClose: (done: () => void) => void) => ({
  close(callback?: (error?: Error) => void) {
    onClose(() => callback?.());
    return this as never;
  },
  closeAllConnections: quiet,
});

test('a second signal exits 1 at once', () => {
  const exits: number[] = [];
  const shutdown = createShutdown({
    server: idleServer(quiet), // never finishes closing
    db: { close: () => Promise.resolve() },
    exit: (code) => exits.push(code),
    log: quiet,
  });
  shutdown('SIGTERM');
  shutdown('SIGINT');
  assert.deepEqual(exits, [1]);
});

test('a shutdown that takes longer than the timeout exits 1', async () => {
  const exits: number[] = [];
  createShutdown({
    server: idleServer((done) => {
      done();
    }),
    db: { close: () => new Promise<void>(quiet) }, // never closes
    exit: (code) => exits.push(code),
    timeoutMs: 20,
    log: quiet,
  })('SIGTERM');
  assert.ok(await waitFor(() => exits.length > 0));
  assert.deepEqual(exits, [1]);
});

test('a failing database close exits 1', async () => {
  const exits: number[] = [];
  createShutdown({
    server: idleServer((done) => {
      done();
    }),
    db: { close: () => Promise.reject(new Error('gone')) },
    exit: (code) => exits.push(code),
    log: quiet,
  })('SIGINT');
  assert.ok(await waitFor(() => exits.length > 0));
  assert.deepEqual(exits, [1]);
});

test('SIGTERM and SIGINT each run the shutdown', () => {
  const target = new EventEmitter();
  const seen: string[] = [];
  onShutdownSignals(target as unknown as NodeJS.Process, (signal) => seen.push(signal));
  target.emit('SIGTERM');
  target.emit('SIGINT');
  assert.deepEqual(seen, ['SIGTERM', 'SIGINT']);
});

test('shutdown stops the DCS link before it closes the database', async () => {
  const order: string[] = [];
  const exits: number[] = [];
  createShutdown({
    server: idleServer((done) => {
      done();
    }),
    db: {
      close: () => {
        order.push('db');
        return Promise.resolve();
      },
    },
    link: {
      stop: () => {
        order.push('link');
        return Promise.resolve();
      },
    },
    exit: (code) => exits.push(code),
    log: quiet,
  })('SIGTERM');
  assert.ok(await waitFor(() => exits.length > 0));
  assert.deepEqual(order, ['link', 'db']);
  assert.deepEqual(exits, [0]);
});

test('shutdown stops the flight-plan expiry timer', async () => {
  const exits: number[] = [];
  let stopped = 0;
  createShutdown({
    server: idleServer((done) => {
      done();
    }),
    db: { close: () => Promise.resolve() },
    expiry: {
      stop: () => {
        stopped += 1;
      },
    },
    exit: (code) => exits.push(code),
    log: quiet,
  })('SIGTERM');
  assert.equal(stopped, 1);
  assert.ok(await waitFor(() => exits.length > 0));
  assert.deepEqual(exits, [0]);
});
