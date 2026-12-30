'use strict';

// Words that only add something (a window of the air plan) take nothing back that another has changed. Where the server refuses them because the plan has moved on since they
// were based on it, as it does once a second by itself, they are sent again on what is there now.
//   isAdding(text) · sendAdding(send, wait) -> the last ack     `send()` sends them on what is there now, `wait()` resolves a little later

const TIMES = 4;
const STALE = 'STALE_FACT';

export const isAdding = (text) => /^\s*WIN\s/i.test(text);

export async function sendAdding(send, wait) {
  let ack = await send();
  for (let i = 1; i < TIMES && ack?.refusal?.code === STALE; i += 1) {
    await wait();
    ack = await send();
  }
  return ack;
}
