// The DCS-gRPC login (DCS-gRPC 0.8's `auth` setting): every call carries the token as X-API-Key. A server with `auth`
// off ignores the header, so the token can be set here first and the login turned on in DCS after it. crc-sync's client
// does the same (crc-sync/src/dcs-grpc-token.js). The connection is not encrypted: the firewall stays the first
// protection.

import * as grpc from '@grpc/grpc-js';

const HEADER = 'x-api-key';

/** The client options that send `token` with every call; none without one. */
export function tokenOptions(token: string | null): grpc.ClientOptions {
  if (token === null) return {};
  const addToken: grpc.Interceptor = (options, nextCall) =>
    new grpc.InterceptingCall(nextCall(options), {
      start(metadata, listener, next) {
        metadata.set(HEADER, token);
        next(metadata, listener);
      },
    });
  return { interceptors: [addToken] };
}
