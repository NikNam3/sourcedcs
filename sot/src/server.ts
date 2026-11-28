// Starts the SOT: reads config from the process env, builds the database, then createApp and listen.

import { readConfig } from './config.ts';

readConfig(process.env);
// Task 2 builds the real Db here, then: createApp({ env: process.env, db }).listen(config.port).
console.error('database layer not implemented');
process.exit(1);
