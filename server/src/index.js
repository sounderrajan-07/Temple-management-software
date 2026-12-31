import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { initDatabase } from './db/init.js';
import { query } from './db/pool.js';
import { optionalAuth } from './middleware/auth.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createV1Router } from './middleware/apiV1.js';
import { runSubscriptionLifecycle } from './utils/lifecycle.js';
import authRoutes from './routes/auth.js';
import templeRoutes from './routes/temples.js';
import operationRoutes from './routes/operations.js';
import communicationRoutes from './routes/communications.js';
import rbacRoutes from './routes/rbac.js';
import superAdminRoutes from './routes/superAdmin.js';
import adminSettingsRoutes from './routes/adminSettings.js';
import devoteesDonationsRoutes from './routes/devoteesDonations.js';
import financeRoutes from './routes/finance.js';
import templeOpsRoutes from './routes/templeOps.js';
import devoteePortalRoutes from './routes/devoteePortal.js';
import staffHomesRoutes from './routes/staffHomes.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(
  cors({
    origin: process.env.CLIENT_URL || true,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'If-Match',
      'X-Temple-Id',
      'X-Organization-Id',
      'X-Request-Id',
    ],
    exposedHeaders: [
      'X-Request-Id',
      'ETag',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
      'X-Idempotency-Replayed',
    ],
  })
);
app.use(requestIdMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));
app.use(optionalAuth);

let readyPromise = null;

export function ensureReady() {
  if (!readyPromise) {
    if (process.env.SKIP_INIT_DB === 'true') {
      readyPromise = query('SELECT 1')
        .then(() => {
          console.log('Database ready (SKIP_INIT_DB=true, DDL/seeding skipped)');
          return { seeded: false, skippedInit: true };
        })
        .catch((err) => {
          readyPromise = null;
          throw err;
        });
    } else {
      readyPromise = initDatabase()
        .then((res) => {
          console.log('Database ready:', res);
          runSubscriptionLifecycle().catch((e) =>
            console.error('Initial lifecycle check error:', e.message)
          );
          return res;
        })
        .catch((err) => {
          readyPromise = null;
          throw err;
        });
    }
  }
  return readyPromise;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'TempleOS API', timestamp: new Date().toISOString() });
});

// Scoped /api/v1 foundation (enveloped responses, request_id, uniform 404 masking)
// Legacy /api/* routes below keep their unwrapped shapes for client/src/api.js compatibility.
app.use('/api/v1', createV1Router());

app.use('/api', async (req, _res, next) => {
  if (req.path === '/health') return next();
  try {
    await ensureReady();
    next();
  } catch (err) {
    next(err);
  }
});

app.use('/api/auth', authRoutes);
app.use('/api', templeRoutes);
app.use('/api', operationRoutes);
app.use('/api/communications', communicationRoutes);
app.use('/api/rbac', rbacRoutes);
app.use('/api/super', superAdminRoutes);
app.use('/api', adminSettingsRoutes);
app.use('/api', devoteesDonationsRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api', templeOpsRoutes);
app.use('/api/devotee', devoteePortalRoutes);
app.use('/api', staffHomesRoutes);

app.use((err, _req, res, _next) => {
  console.error('API Error:', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

if (!process.env.VERCEL) {
  ensureReady()
    .then(() => {
      setInterval(() => {
        runSubscriptionLifecycle().catch((e) =>
          console.error('Scheduled lifecycle check error:', e.message)
        );
      }, 6 * 60 * 60 * 1000);
      app.listen(PORT, () => {
        console.log(`🚀 TempleOS Express server listening on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

export default app;
