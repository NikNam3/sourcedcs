// The process entry point of the weather service.

import { createSotClient } from 'sot-client';

import { readConfig } from './config.ts';
import { createWeatherService } from './service.ts';

const { sotUrl, sotKey, restartHourZ } = readConfig(process.env);
const log = {
  info: (text: string): void => {
    console.log(`${new Date().toISOString()} ${text}`);
  },
  error: (text: string): void => {
    console.error(`${new Date().toISOString()} ${text}`);
  },
};
const running = createWeatherService({
  sot: createSotClient({ baseUrl: sotUrl, appKey: sotKey }),
  restartHourZ,
  log,
}).start();
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    running.stop();
    process.exit(0);
  });
}
