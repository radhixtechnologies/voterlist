import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase, getActiveDbType, getDatabaseHealth } from './db.js';
import { requestIdMiddleware } from './middleware/logger.js';

// Route imports
import authRoutes from './routes/auth.js';
import voterRoutes from './routes/voters.js';
import userRoutes from './routes/users.js';
import statsRoutes from './routes/stats.js';
import auditRoutes from './routes/audit.js';
import settingsRoutes from './routes/settings.js';
import masterDataRoutes from './routes/masterData.js';
import importRoutes from './routes/imports.js';
import reportRoutes from './routes/reports.js';
import mobileRoutes from './routes/mobile.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

let dbInitPromise = null;
export async function ensureDatabase() {
  if (!dbInitPromise) {
    dbInitPromise = initDatabase().catch(err => {
      console.error('Database initialization error:', err.message);
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

ensureDatabase().catch(() => {});

const allowedOrigins = new Set(
  (process.env.CORS_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000'))
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
);

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.size === 0 || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin is not allowed by CORS.'));
  },
}));

app.use(requestIdMiddleware);
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Ensure /api prefix compatibility on serverless platforms
app.use((req, res, next) => {
  if (!req.url.startsWith('/api') && !req.url.startsWith('/assets') && !req.url.includes('.')) {
    req.url = '/api' + req.url;
  }
  next();
});

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    if (req.url.startsWith('/api')) {
      console.log(`[API] ${req.method} ${req.url} ${res.statusCode} - ${duration}ms (${req.requestId})`);
    }
  });
  next();
});

// Health check with live database verification
app.get('/api/health', async (req, res) => {
  try {
    await ensureDatabase();
  } catch {
    // Reported safely below
  }
  const dbHealth = await getDatabaseHealth();
  const statusCode = dbHealth.connected ? 200 : 503;

  res.status(statusCode).json({
    status: dbHealth.connected ? 'online' : 'degraded',
    timestamp: new Date().toISOString(),
    service: 'CivicPulse Voter Management Portal API',
    database: getActiveDbType(),
    dbHealth,
    version: '2.0.0',
  });
});

// Ensure DB is ready before API endpoints
app.use(async (req, res, next) => {
  if (req.url === '/api/health' || req.url === '/api/mobile/health') return next();
  try {
    await ensureDatabase();
    next();
  } catch (err) {
    res.status(503).json({
      status: 'degraded',
      message: 'Central database connection error: ' + (err.message || 'Database unavailable'),
      hint: 'Verify DATABASE_URL and PostgreSQL availability. Production refuses silent SQLite fallback.',
    });
  }
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/voters', voterRoutes);
app.use('/api/users', userRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/master-data', masterDataRoutes);
app.use('/api/imports', importRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/mobile', mobileRoutes);

// Serve frontend dist in production/local standalone
const distPath = path.join(__dirname, '..', 'dist');
app.use(express.static(distPath));

app.get('*', (req, res, next) => {
  if (req.url.startsWith('/api')) return next();
  res.sendFile(path.join(distPath, 'index.html'), err => {
    if (err) next();
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error(`Unhandled server error [${req.requestId}]:`, err);
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  res.status(status).json({
    message: err.message || 'Internal server error occurred.',
    requestId: req.requestId,
    error: process.env.NODE_ENV === 'development' ? err.stack : undefined,
  });
});

export default app;

const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule && process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(` CivicPulse Voter Management Server running on port ${PORT}`);
    console.log(` API Base: http://localhost:${PORT}/api`);
    console.log(`=======================================================`);
  });
}
