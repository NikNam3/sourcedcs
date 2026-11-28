'use strict';
require('dotenv').config();
const log = require('./src/log');

const GrpcClient = require('./src/grpc-client');
const SrsClient  = require('./src/srs-client');
const { createApp } = require('./src/app');
const { createAirfieldIndex } = require('./src/airfields');

const PORT = parseInt(process.env.PORT, 10) || 3000;

// One airfield ICAO index for the gRPC client (airport tags) and the Boards (divert destinations); it reads refdata/ on
// first use per theater, not here.
const airfields  = createAirfieldIndex(process.env);
const grpcClient = new GrpcClient({ airfields });
const srsClient  = new SrsClient();
const app = createApp({ env: process.env, grpcClient, srsClient, airfields });
app.start();

app.server.listen(PORT, () => {
  log.logger('server').info('listening', { url: `http://localhost:${PORT}` });
});

grpcClient.connect();
srsClient.connect();
