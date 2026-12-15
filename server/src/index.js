import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { initDatabase } from './db/init.js';
import { optionalAuth } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import templeRoutes from './routes/temples.js';
import operationRoutes from './routes/operations.js';
import communicationRoutes from './routes/communications.js';
import rbacRoutes from './routes/rbac.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(cors({ origin: process.env.CLIENT_URL || true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));
app.use(optionalAuth);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'TempleOS API', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api', templeRoutes);
app.use('/api', operationRoutes);
app.use('/api/communications', communicationRoutes);
app.use('/api/rbac', rbacRoutes);

app.use((err, _req, res, _next) => {
  console.error('API Error:', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

initDatabase()
  .then((res) => {
    console.log('Database ready:', res);
    app.listen(PORT, () => {
      console.log(`🚀 TempleOS Express server listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
