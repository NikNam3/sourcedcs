import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import express from 'express';

import { listen } from '../src/listen.ts';

test('listen resolves once listening, and rejects with a one-line error when the port is in use', async () => {
  const first = await listen(express(), 0);
  try {
    const { port } = first.address() as AddressInfo;
    const error: unknown = await listen(express(), port).then(
      () => assert.fail('listen on a used port resolved'),
      (rejection: unknown) => rejection,
    );
    assert.ok(error instanceof Error);
    assert.match(error.message, /EADDRINUSE/);
    assert.doesNotMatch(error.message, /\n/);
  } finally {
    await new Promise<void>((resolve) =>
      first.close(() => {
        resolve();
      }),
    );
  }
});
