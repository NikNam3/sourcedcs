'use strict';

// The DCS-gRPC login (DCS-gRPC 0.8's `auth` setting): every call carries the token as X-API-Key. A server with `auth` off
// ignores the header, so the token can be set here first and the login turned on in DCS after it. The SOT's link does
// the same (sot/src/sim/dcs-token.ts). The connection is not encrypted: the firewall stays the first protection.

const grpc = require('@grpc/grpc-js');

const HEADER = 'x-api-key';

/** The client options that send CRCSYNC_DCS_GRPC_TOKEN with every call; none when it is unset or empty. */
function tokenOptions(env) {
  const token = env.CRCSYNC_DCS_GRPC_TOKEN;
  if (!token) return {};
  const addToken = (options, nextCall) => new grpc.InterceptingCall(nextCall(options), {
    start(metadata, listener, next) {
      metadata.set(HEADER, token);
      next(metadata, listener);
    },
  });
  return { interceptors: [addToken] };
}

module.exports = { tokenOptions };
