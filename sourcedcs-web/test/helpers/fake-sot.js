'use strict';
/* A stand-in for a sot-client in the route tests. It holds no domain logic: each
   test scripts what `get` and `send` answer with `handle({get, send})`, and
   reads what was sent from `sends`. setDown(true) answers like the real client
   while the SOT cannot be reached: `get` gives the last OK answer marked
   old (or NONE UNREACHABLE), `send` gives {ok: false, status: 0}. */

function createFakeSot() {
  let down = false;
  let onGet = () => ({ state: 'NONE', reason: 'UNKNOWN_ITEM' });
  let onSend = () => ({ ok: false, status: 500, error: 'not scripted' });
  const lastOk = new Map();
  const sends = [];

  async function get(domain, item) {
    const topic = domain + '.' + item;
    if (down) {
      const last = lastOk.get(topic);
      return last ? { ...last, old: true } : { state: 'NONE', reason: 'UNREACHABLE' };
    }
    const answer = await onGet(domain, item);
    if (answer.state === 'OK') lastOk.set(topic, answer);
    else lastOk.delete(topic);
    return answer;
  }

  async function send(domain, item, body, actor) {
    sends.push({ domain, item, body, actor });
    if (down) return { ok: false, status: 0, error: 'unreachable' };
    return onSend(domain, item, body, actor);
  }

  function handle(handlers) {
    if (handlers.get) onGet = handlers.get;
    if (handlers.send) onSend = handlers.send;
  }

  function setDown(value) { down = Boolean(value); }

  return { get, send, handle, setDown, sends };
}

module.exports = { createFakeSot };
