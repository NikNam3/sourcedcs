// Starts an HTTP app listening on a port: resolves once it listens, rejects when listening fails (EADDRINUSE,
// EACCES), so the failure reaches the start-up error handling instead of escaping as an 'error' event.

import type { Server } from 'node:http';

import type express from 'express';

export function listen(app: express.Express, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port);
    const onError = (error: Error): void => {
      reject(error);
    };
    server.once('error', onError);
    server.once('listening', () => {
      server.off('error', onError);
      resolve(server);
    });
  });
}
