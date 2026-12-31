import dotenv from 'dotenv';
import { closeDb } from '../db/pool.js';
import { runSubscriptionLifecycle } from '../utils/lifecycle.js';

dotenv.config();

runSubscriptionLifecycle()
  .then((summary) => {
    console.log('[lifecycle:run] completed:', JSON.stringify(summary));
    return closeDb();
  })
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('[lifecycle:run] error:', err.message);
    await closeDb().catch(() => {});
    process.exit(1);
  });
