'use strict';

// The text to speech (docs/adr/0196): the piper container (repo piper/), over HTTP, for the simulated pilots (voices/) and the
// ATIS (atis/speech.js), each with a client of its own. It is asked for one call at a time and answers with Opus frames as SRS
// sends them, each behind its length (16 bits, big endian). Down, slow or wrong is one answer: null. Logged once, until it
// answers again.

const TIMEOUT_MS = 20_000;

/** CRCSYNC_PIPER_URL, null when unset; one that is no URL stops start-up. */
function piperUrlOf(env) {
  const url = env.CRCSYNC_PIPER_URL?.trim();
  if (!url) return null;
  if (!URL.canParse(url)) throw new Error('CRCSYNC_PIPER_URL is not a URL');
  return url;
}

/** The frames of an answer; throws when it is not made of whole ones. */
function framesOf(body) {
  const frames = [];
  for (let at = 0; at < body.length;) {
    const end = at + 2 + (at + 2 <= body.length ? body.readUInt16BE(at) : Infinity);
    if (end > body.length || end === at + 2) throw new Error('the answer is not whole frames');
    frames.push(body.subarray(at + 2, end));
    at = end;
  }
  if (!frames.length) throw new Error('the answer is empty');
  return frames;
}

/**
 * @param {{ url: string, fetch?: typeof fetch, log: { warn, info } }} d
 * @returns {{ isBusy(): boolean, speak({ text, model, speaker, speed, sound }): Promise<Buffer[]|null> }}
 */
function createPiper({ url, fetch = globalThis.fetch, log }) {
  let isBusy = false;
  let isDown = false;

  async function ask(body) {
    const res = await fetch(new URL('/speak', url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return framesOf(Buffer.from(await res.arrayBuffer()));
  }

  return {
    isBusy: () => isBusy,
    async speak(body) {
      if (isBusy) throw new Error('one call at a time');
      isBusy = true;
      try {
        const frames = await ask(body);
        if (isDown) log.info('the text to speech answers again');
        isDown = false;
        return frames;
      } catch (e) {
        if (!isDown) log.warn('no text to speech, nothing is said', { reason: e.cause?.code ?? e.message });
        isDown = true;
        return null;
      } finally {
        isBusy = false;
      }
    },
  };
}

module.exports = { createPiper, framesOf, piperUrlOf };
