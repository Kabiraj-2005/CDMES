// Entry point: npm start
import { config } from './config/env.js';
import { createApp } from './app.js';
import { createInitialAccounts } from './utils/seed.js';
import { startWorker } from './services/worker.js';

await createInitialAccounts();
startWorker(); // the SQS worker runs inside the same process for this project

createApp().listen(config.port, () => {
  console.log(`CDEMS running in ${config.cloudMode.toUpperCase()} mode on http://localhost:${config.port}`);
});
