import dotenv from 'dotenv';
if (!process.env.VERCEL) {
  dotenv.config({ override: true });
}
import dns from 'dns';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { isDatabaseConfigured } from './src/db/index.ts';
import { ensureDatabaseSeeded } from './src/db/seed.ts';
import adminRoutes from './src/server/routes/admin.ts';
import authRoutes from './src/server/routes/auth.ts';
import storageRoutes from './src/server/routes/storage.ts';
import tenantRoutes from './src/server/routes/tenant.ts';

dns.setDefaultResultOrder('ipv4first');

const app = express();

app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Lazy DB seed guard executed on first API request (never at module load time)
app.use('/api', async (_req, res, next) => {
  if (!isDatabaseConfigured()) {
    return res.status(503).json({
      error:
        'Database configuration missing: set SUPABASE_DB_URL in your deployment Environment Variables.',
    });
  }
  try {
    await ensureDatabaseSeeded();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
      return next();
    }
    res.status(503).json({
      error: 'Database service is initializing or temporarily unavailable. Please retry in a moment.',
    });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'nootaayo',
    database: process.env.SQL_HOST && !process.env.VERCEL ? 'cloudsql' : 'supabase',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/tenant', tenantRoutes);
app.use('/api/storage', storageRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use(
  '/api',
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error('Unhandled API error:', err);
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof Error ? err.message : 'Unexpected server error.';
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  },
);

const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

if (isProduction && !process.env.VERCEL) {
  const distDir = path.resolve(process.cwd(), 'dist');
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
    }
  });
} else if (!process.env.VERCEL) {
  const vitePkg = 'vite';
  import(/* @vite-ignore */ vitePkg)
    .then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      }),
    )
    .then((vite) => {
      app.use(vite.middlewares);
    })
    .catch(console.error);
}

// Start listener only when not running as a Vercel serverless function
if (!process.env.VERCEL) {
  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NOOTAAYO server listening on http://0.0.0.0:${PORT}`);
  });
}

export default app;
