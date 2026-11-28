'use strict';
// Hands stream messages to the app's handlers, safely. A handler that throws, or an event whose data is not what
// the SOT sends, is reported through onError and skipped: the cursor has already moved past it, so a poison
// event is never redelivered. The default report names the event, topic and seq, never payload values.

function defaultOnError(error, context) {
  console.error('sot-client stream:', JSON.stringify(context), error instanceof Error ? error.message : error);
}

function createStreamEvents(handlers) {
  const onError = handlers.onError ?? defaultOnError;
  const report = (error, context) => {
    try {
      onError(error, context);
    } catch (inner) {
      defaultOnError(inner, { ...context, handler: 'onError' });
    }
  };
  // Calls one handler; a throw is reported, never passed on.
  const call = (handler, context, ...args) => {
    const fn = handlers[handler];
    if (fn === undefined) return;
    try {
      fn(...args);
    } catch (error) {
      report(error, { handler, ...context });
    }
  };

  // One SSE message ({ id, event, data }) with its data still text.
  const message = ({ event, data }) => {
    if (event !== 'change' && event !== 'resync') return;
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch {
      report(new Error('event data is not JSON'), { event });
      return;
    }
    if (typeof parsed !== 'object' || parsed === null || typeof parsed.topic !== 'string') {
      report(new Error('event data has no topic'), { event });
      return;
    }
    const { topic } = parsed;
    if (event === 'resync') {
      call('onResync', { event, topic }, topic);
      return;
    }
    if (!Number.isSafeInteger(parsed.seq)) {
      report(new Error('change has no integer seq'), { event, topic });
      return;
    }
    const { seq, payload } = parsed;
    call('onChange', { event, topic, seq }, { topic, seq, payload });
  };

  return {
    message,
    state: (...args) => call('onState', { state: args[0] }, ...args),
    report,
  };
}

module.exports = { createStreamEvents };
